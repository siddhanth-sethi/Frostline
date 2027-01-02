// Type your own payments and see what the engine makes of them.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CODE_LINKS, RUN_SERVER } from '../data/code.ts';
import { RULE_WORDS } from '../demo/Panel.tsx';
import { RULES, type RuleName } from '../engine/types.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { Checks, type ChecksWorker } from '../tryit/Checks.tsx';
import { Editor, type Rows } from '../tryit/Editor.tsx';
import { build, STORY } from '../tryit/ledger.ts';
import { surprise } from '../tryit/random.ts';
import { Results } from '../tryit/Results.tsx';
import { Button } from '../ui/Button.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';

/** 1 to 65,536, each as likely as the next: a 16-bit number needs no remainder taken. */
const newSeed = () => 1 + crypto.getRandomValues(new Uint16Array(1))[0];

export interface TryProps {
  createBackend?: BackendFactory;
  createWorker?: () => ChecksWorker;
}

export function Try({ createBackend, createWorker }: TryProps) {
  const { backend, retry } = useBackend(createBackend);
  const [rows, setRows] = useState<Rows>(STORY);
  /** The seed of the random example on screen, until something in it is changed. */
  const [example, setExample] = useState<number | null>(null);
  const [rule, setRule] = useState<RuleName>('victims_first');
  const built = useMemo(() => build(rows.openings, rows.payments), [rows]);

  const change = (next: Rows) => {
    setRows(next);
    setExample(null);
  };

  return (
    <>
      <SiteHeader />
      <main className="page">
        <div className="stack">
          <h1>Try it</h1>
          <p>
            Change these payments and the C++ engine works them out again, here in your browser. Nothing you type is
            saved or sent anywhere.
          </p>
          <div className="row">
            <Button
              variant="secondary"
              onClick={() => {
                const seed = newSeed();
                setRows(surprise(seed));
                setExample(seed);
              }}
            >
              Surprise me
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                change(STORY);
                setRule('victims_first');
              }}
            >
              Reset
            </Button>
            <span role="status">{example === null ? '' : `Random example, seed ${example}.`}</span>
          </div>
        </div>
        <Editor rows={rows} problems={built.problems} onChange={change} />
        <fieldset className="section rules">
          <legend>Rule</legend>
          {RULES.map((r) => (
            <label key={r} className="check">
              <input type="radio" name="rule" value={r} checked={rule === r} onChange={() => setRule(r)} />
              {RULE_WORDS[r]}
            </label>
          ))}
        </fieldset>
        <Results backend={backend} built={built} rule={rule} onRetry={retry} />
        <Checks createWorker={createWorker} />
        <section className="section stack" aria-labelledby="code-title">
          <h2 id="code-title">Check the code too</h2>
          <ul className="links">
            {CODE_LINKS.map(([text, href]) => (
              <li key={href}>
                <a href={href}>{text}</a>
              </li>
            ))}
          </ul>
          <p>
            To run the server that saves every payment to disk, you need Docker. The <Link to="/lab">Lab page</Link> shows
            a recording of it.
          </p>
          <pre className="code-block">{RUN_SERVER}</pre>
        </section>
      </main>
    </>
  );
}
