import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { calculate, type Calculation, type Pick } from '../checker/calc.ts';
import { Parser, type ParserWorker } from '../checker/client.ts';
import { buildLetter } from '../checker/letter.ts';
import { parseAmount } from '../checker/parse/amount.ts';
import { formatDate } from '../checker/parse/date.ts';
import type { Built, Mapping } from '../checker/parse/statement.ts';
import type { Source } from '../checker/serve.ts';
import { Add } from '../checker/ui/Add.tsx';
import { Choose, type Picked } from '../checker/ui/Choose.tsx';
import { Checks, Columns } from '../checker/ui/Columns.tsx';
import { Outcome } from '../checker/ui/Outcome.tsx';
import { Request } from '../checker/ui/Request.tsx';
import { Entries, ErrorSummary, type Problem } from '../checker/ui/Summary.tsx';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { formatPaise } from '../lib/money.ts';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/fields.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';

export interface CheckProps {
  createBackend?: BackendFactory;
  createParser?: () => ParserWorker;
}

/** Everything typed or loaded lives in this one component, so leaving it forgets it all. */
function Checker({ createBackend, createParser, onReset }: CheckProps & { onReset: () => void }) {
  const { backend } = useBackend(createBackend);
  const parser = useRef<Parser | null>(null);
  useEffect(() => {
    parser.current = new Parser(createParser);
    return () => parser.current?.dispose();
  }, [createParser]);

  const [headers, setHeaders] = useState<string[] | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [built, setBuilt] = useState<Built | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Picked>(new Map());
  const [last4, setLast4] = useState('');
  const [complaint, setComplaint] = useState('');
  const [result, setResult] = useState<Calculation | null>(null);
  const latest = useRef(0);

  // Only the newest answer is shown, however long an older one takes.
  const ask = useCallback(async <T,>(work: () => Promise<T>, done: (value: T) => void) => {
    const mine = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const value = await work();
      if (mine === latest.current) done(value);
    } catch (e) {
      if (mine === latest.current) setError((e as Error).message);
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, []);

  const read = (source: Source) => {
    setHeaders(null);
    setBuilt(null);
    setPicked(new Map());
    void ask(
      () => parser.current!.read(source),
      (r) => {
        setHeaders(r.headers);
        setMapping(r.mapping);
        setBuilt(r.built);
      },
    );
  };

  const remap = (next: Mapping) => {
    setMapping(next);
    setPicked(new Map());
    void ask(() => parser.current!.build(next), setBuilt);
  };

  const statement = built?.ok ? built.statement : null;
  const { picks, errors } = useMemo(() => {
    const picks: Pick[] = [];
    const errors = new Map<number, string>();
    for (const [index, typed] of picked) {
      const credit = statement?.entries[index]?.credit ?? 0;
      if (!typed.trim()) {
        picks.push({ index, amount: credit });
        continue;
      }
      const amount = parseAmount(typed)?.paise ?? 0;
      if (amount <= 0 || amount > credit) errors.set(index, 'Enter an amount up to the credit itself.');
      else picks.push({ index, amount });
    }
    picks.sort((a, b) => a.index - b.index);
    return { picks, errors };
  }, [picked, statement]);

  const ready = statement !== null && picks.length > 0 && errors.size === 0;
  const key = ready ? picks.map((p) => `${p.index}:${p.amount}`).join() : '';
  useEffect(() => {
    setResult(null);
    if (!backend || !ready) return;
    let current = true;
    calculate(backend, statement, picks)
      .then((r) => current && setResult(r))
      .catch(() => current && setError('The calculation could not run. Reload the page and try again.'));
    return () => {
      current = false;
    };
    // `key` stands for the picks.
  }, [backend, statement, key]);

  const badLast4 = last4 !== '' && !/^\d{4}$/.test(last4);
  const draft =
    result && statement
      ? buildLetter({
          last4: badLast4 ? '' : last4,
          complaint,
          credits: picks.map((p) => {
            const e = statement.entries[p.index];
            return { amount: p.amount, date: formatDate(e.date), reference: e.reference };
          }),
          balance: result.balance,
          hold: result.hold,
          release: result.release,
        })
      : '';

  const problems: Problem[] = [];
  if (error) problems.push({ field: 'statement-file', text: `Statement: ${error}` });
  if (built && !built.ok) problems.push({ field: 'columns', text: `Columns: ${built.error}` });
  for (const [index, message] of errors) {
    const date = formatDate(statement!.entries[index].date);
    problems.push({ field: `amount-${index}`, text: `Disputed amount on ${date}: ${message}` });
  }
  if (badLast4) problems.push({ field: 'last4', text: 'Last 4 digits: enter four digits, or leave it empty.' });

  return (
    <>
      <section className="section stack no-print" aria-labelledby="step-1">
        <h2 id="step-1">1. Add your statement</h2>
        <Add onSource={read} busy={busy} />
        {busy && <p role="status">Reading…</p>}
        {error && <Notice role="alert">{error}</Notice>}
        {built && <Checks built={built} />}
        {headers && (
          <details id="columns" open={!built?.ok}>
            <summary>Check the columns</summary>
            <Columns headers={headers} mapping={mapping} onChange={remap} />
          </details>
        )}
        {headers && (
          <div>
            <Button variant="secondary" onClick={onReset}>
              Start again
            </Button>
          </div>
        )}
      </section>

      {statement && (
        <section className="section stack no-print" aria-labelledby="step-2">
          <h2 id="step-2">2. Pick the disputed payment</h2>
          <Choose entries={statement.entries} picked={picked} errors={errors} onPick={setPicked} />
          <div className="row pair" style={{ alignItems: 'flex-start' }}>
            <TextInput
              id="last4"
              label="Last 4 digits of your account (optional)"
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              value={last4}
              error={badLast4 ? 'Enter four digits, or leave it empty.' : undefined}
              onChange={(e) => setLast4(e.target.value)}
            />
            <TextInput
              id="complaint"
              label="Complaint number (optional)"
              autoComplete="off"
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
            />
          </div>
        </section>
      )}

      <ErrorSummary problems={problems} />

      {result && statement && (
        <>
          <section className="section stack" aria-labelledby="step-3">
            <h2 id="step-3">3. Result</h2>
            <Entries
              entries={[
                { name: 'Statement', value: `${statement.entries.length.toLocaleString('en-IN')} rows read`, field: 'statement-file' },
                {
                  name: 'Disputed payment',
                  value: picks.map((p) => `${formatDate(statement.entries[p.index].date)}, ${formatPaise(p.amount)}`).join('; '),
                  field: `pick-${picks[0]?.index}`,
                },
                { name: 'Account ending', value: (!badLast4 && last4) || 'Left out', field: 'last4' },
                { name: 'Complaint number', value: complaint.trim() || 'Left out', field: 'complaint' },
              ]}
            />
            <Outcome entries={statement.entries} result={result} />
          </section>
          {result.release > 0 && (
            <section className="section stack" aria-labelledby="step-4">
              <h2 id="step-4" className="no-print">
                4. Your request
              </h2>
              <Request draft={draft} />
            </section>
          )}
        </>
      )}
    </>
  );
}

export function Check(props: CheckProps) {
  const [round, setRound] = useState(0);
  const restart = useCallback(() => setRound((n) => n + 1), []);
  // A page restored by the browser's back button would still hold the statement.
  useEffect(() => {
    window.addEventListener('pagehide', restart);
    return () => window.removeEventListener('pagehide', restart);
  }, [restart]);

  return (
    <>
      <SiteHeader />
      <main className="page">
        <div className="column stack">
          <h1>Check a frozen account</h1>
          <p className="no-print">
            Your file stays in this tab. Nothing is uploaded. You can switch off your internet and it still works.
          </p>
          <Checker key={round} {...props} onReset={restart} />
        </div>
      </main>
    </>
  );
}
