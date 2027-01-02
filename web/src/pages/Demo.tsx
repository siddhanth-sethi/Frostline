import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router';
import { Panel, Totals } from '../demo/Panel.tsx';
import { LAST_STEP, MAX_MINUTES, questionFor, STEPS } from '../demo/script.ts';
import { useShortcuts } from '../demo/shortcuts.ts';
import { useDemoEngine } from '../demo/useDemoEngine.ts';
import type { RuleName, Stats } from '../engine/types.ts';
import type { BackendFactory } from '../engine/useBackend.ts';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { AccountTable } from '../trail/AccountTable.tsx';
import { Trail, TrailList } from '../trail/Trail.tsx';
import { Button } from '../ui/Button.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';
import { StepBar } from '../ui/StepBar.tsx';

const clamp = (n: number) => (Number.isInteger(n) && n >= 1 && n <= LAST_STEP ? n : 1);
const defaultMinutes = (step: number) => (step === 7 ? 13 : MAX_MINUTES);
const count = (n: number) => n.toLocaleString('en-IN');

function Counters({ stats }: { stats: Stats | null }) {
  return (
    <p className="row amount counters">
      <span>Simulated UPI traffic</span>
      <span data-testid="payments">{stats ? `${count(stats.payments)} payments` : 'starting…'}</span>
      <span>
        {stats?.state === 'full' ? 'paused at the limit' : stats?.state === 'running' ? `${count(stats.perSecond)}/s` : ''}
      </span>
    </p>
  );
}

export function Demo({ createBackend }: { createBackend?: BackendFactory }) {
  const [params, setParams] = useSearchParams();
  const step = clamp(Number(params.get('step') ?? 1));
  const [rule, setRule] = useState<RuleName>('victims_first');
  // The slider's value, and the step it was set for: a new step starts from that step's default.
  const [slider, setSlider] = useState(() => ({ step, minutes: defaultMinutes(step) }));
  if (slider.step !== step) setSlider({ step, minutes: defaultMinutes(step) });
  const minutes = slider.minutes;
  const setMinutes = (next: number) => setSlider({ step, minutes: next });
  const [presenter, setPresenter] = useState(false);
  const [notes, setNotes] = useState(false);
  const [asTable, setAsTable] = useState(false);
  const narrow = useMediaQuery('(max-width: 639px)');

  const question = questionFor(step, rule, minutes);
  const { stats, story, result, fresh, failed, retry } = useDemoEngine(createBackend, question);

  // Where we are heading. Keys can arrive faster than the page redraws, so this runs ahead of
  // `step`. It follows the address only when something else changed it: back, forward, a link.
  const heading = useRef(step);
  const location = useLocation();
  const arrivedBy = useNavigationType();
  useEffect(() => {
    if (arrivedBy === 'POP' || !location.state?.own) heading.current = step;
  }, [location, arrivedBy, step]);
  const goTo = useCallback(
    (next: number) => {
      const to = clamp(next);
      if (to === heading.current) return;
      heading.current = to;
      setParams(to === 1 ? {} : { step: String(to) }, { state: { own: true } });
    },
    [setParams],
  );
  const move = (by: number) => {
    const to = heading.current + by;
    if (to >= 1 && to <= LAST_STEP) goTo(to);
  };
  useEffect(() => {
    document.documentElement.style.fontSize = presenter ? '125%' : '';
    return () => {
      document.documentElement.style.fontSize = '';
    };
  }, [presenter]);

  const restart = () => {
    setRule('victims_first');
    setNotes(false);
    goTo(1);
  };
  useShortcuts({
    next: () => move(1),
    back: () => move(-1),
    rule: setRule,
    restart,
    presenter: () => setPresenter((on) => !on),
    notes: () => setNotes((on) => !on),
  });

  const marked = step >= 5;
  const current = fresh ? result : null;
  const at = STEPS[step - 1];
  const caption = story ? at.caption({ story, current }) : '…';

  return (
    <>
      <SiteHeader menu={!presenter} wide>
        <Counters stats={stats} />
      </SiteHeader>
      <main className="page page-wide workspace stack">
        <h1 className="sr-note">Guided demo</h1>
        {failed && (
          <Notice role="alert">
            The engine could not load. <Button onClick={retry}>Try again</Button>
          </Notice>
        )}
        <Totals result={result} marked={marked} highlight={step === 6} />
        <div className="demo-grid">
          <div className="stack">
            <section aria-label="Money trail" className="stack" data-step={step}>
              <div className="row toolbar no-print">
                <Button variant="secondary" aria-pressed={asTable} onClick={() => setAsTable((on) => !on)}>
                  View as table
                </Button>
                <Button variant="secondary" aria-pressed={notes} onClick={() => setNotes((on) => !on)}>
                  Notes
                </Button>
                {step > 1 && (
                  <Button variant="secondary" onClick={restart}>
                    Restart
                  </Button>
                )}
              </div>
              {step === 1 && (
                <div className="stack">
                  <p className="display amount">{stats ? count(stats.payments) : '…'}</p>
                  <p className="quiet">payments so far, between made-up people, shops, wholesalers and employers.</p>
                </div>
              )}
              {result &&
                (asTable ? (
                  <AccountTable result={result} marked={marked} />
                ) : narrow ? (
                  <TrailList result={result} marked={marked} />
                ) : (
                  <Trail key={step >= LAST_STEP ? 'ring' : 'asha'} result={result} marked={marked} animate={step === 5 || step === LAST_STEP} />
                ))}
              {step >= 5 && step <= 7 && (
                <div className="field range">
                  <label htmlFor="minutes">
                    Reported after <span className="amount">{minutes}</span> min
                  </label>
                  <input
                    id="minutes"
                    type="range"
                    min={0}
                    max={MAX_MINUTES}
                    step={1}
                    value={minutes}
                    onChange={(e) => setMinutes(Number(e.target.value))}
                  />
                </div>
              )}
            </section>
            {notes && <Notice>{at.note}</Notice>}
            <StepBar
              step={step}
              total={LAST_STEP}
              title={at.title}
              caption={caption}
              nextLabel={step === 4 ? 'Report the fraud' : undefined}
              onBack={() => move(-1)}
              onNext={() => move(1)}
            />
          </div>
          <Panel result={result} marked={marked} rule={rule} onRule={setRule} />
        </div>
        <p className="quiet no-print">
          Keys: right arrow or space for next, left for back, 1 to 3 for the rule, R restart, P presenter view, N notes.
        </p>
      </main>
    </>
  );
}
