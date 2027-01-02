import { useEffect, useRef, useState } from 'react';
import { REPO_URL } from '../data/links.ts';
import { ServerBackend, type ServerStats } from '../engine/server.ts';
import { follow, killed, type Crash } from '../lab/events.ts';
import { RateChart } from '../lab/RateChart.tsx';
import { Button } from '../ui/Button.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';

const createDefault = () => new ServerBackend();
const count = (n: number) => n.toLocaleString('en-IN');
const KEEP = 120; // one a half second

export interface LabProps {
  /** Whether this copy of the site was built to sit in front of an engine. */
  hasApi?: boolean;
  hasVideo?: boolean;
  createBackend?: () => ServerBackend;
}

function Offline({ hasVideo }: { hasVideo: boolean }) {
  return (
    <div className="stack">
      <p>The lab runs on your own machine. It needs Docker.</p>
      <pre className="code-block">{`git clone ${REPO_URL}.git && cd frostline\nmake up    # then open http://localhost:8787/lab`}</pre>
      {hasVideo && (
        <video controls preload="none" width="100%" src={`${import.meta.env.BASE_URL}media/crash.mp4`}>
          A recording of the engine being killed and recovering.
        </video>
      )}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p>{label}</p>
      <p className="metric amount">{value}</p>
    </div>
  );
}

function Health({ state }: { state: ServerStats['state'] }) {
  if (state === 'ready') return <Notice tone="good">The engine is ready.</Notice>;
  return (
    <Notice tone={state === 'down' ? 'bad' : 'warn'}>The engine is {state === 'down' ? 'down' : 'recovering'}.</Notice>
  );
}

function Live({ backend }: { backend: ServerBackend }) {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [rates, setRates] = useState<(number | null)[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const crash = useRef<Crash | null>(null);
  const last = useRef<ServerStats | null>(null);

  useEffect(
    () =>
      backend.onStats((s) => {
        const up = s.state === 'ready';
        // A cluster with a shard away still reports each shard, so show what it says.
        setStats(up || s.shards?.length ? s : (old) => old && { ...old, state: s.state });
        if (up) last.current = s;
        // No answer is a gap in the chart, not a rate of nothing.
        setRates((r) => [...r, up ? s.perSecond : null].slice(-KEEP));
        if (!crash.current) return;
        const next = follow(crash.current, s, Date.now());
        crash.current = next.crash;
        if (next.lines.length) setLog((l) => [...next.lines.reverse(), ...l]);
      }),
    [backend],
  );

  const act = (work: () => Promise<void>) => () => {
    setProblem('');
    work().catch((e: Error) => setProblem(`That did not work: ${e.message}.`));
  };
  const doCrash = act(async () => {
    const payments = last.current?.payments ?? 0;
    crash.current = { at: Date.now(), payments, startedMs: last.current?.startedMs ?? 0, seenDown: false };
    setLog((l) => [killed(payments), ...l]);
    await backend.crash();
  });

  return (
    <div className="stack">
      <div className="row">
        <Button onClick={act(() => backend.startSim({ rate: 9500, accounts: 20000, seed: 42 }))}>Start traffic</Button>
        <Button variant="secondary" onClick={act(() => backend.stopSim())}>
          Stop traffic
        </Button>
        <Button variant="secondary" onClick={doCrash}>
          Crash the engine
        </Button>
      </div>
      {problem && <Notice role="alert">{problem}</Notice>}
      {stats && <Health state={stats.state} />}
      {!stats && <p>Waiting for the engine…</p>}
      {stats && (
        <>
          <div className="strip strip-4">
            <Figure label="Payments saved" value={count(stats.payments)} />
            <Figure label="A second" value={count(stats.perSecond)} />
            <Figure label="Commit time, p99" value={`${stats.commitP99Ms.toFixed(1)} ms`} />
            <Figure label="Log position" value={count(stats.lsn)} />
          </div>
          <p className="small">
            State hash <code data-testid="hash">{stats.stateHash}</code>
          </p>
          <RateChart values={rates} />
          {stats.shards.length > 0 && (
            <LedgerTable
              caption="Shards"
              columns={[{ head: 'Shard' }, { head: 'State' }, { head: 'Payments', numeric: true }]}
              rows={stats.shards.map((s) => ({ key: s.id, cells: [`Shard ${s.id}`, s.state, count(s.payments)] }))}
            />
          )}
        </>
      )}
      <section className="section stack" aria-labelledby="events">
        <h2 id="events">What happened</h2>
        {log.length === 0 && <p className="quiet">Start traffic, then crash the engine.</p>}
        <ul aria-live="polite">
          {log.map((line, i) => (
            <li key={log.length - i}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Lab({ hasApi = __HAS_API__, hasVideo = __HAS_VIDEO__, createBackend = createDefault }: LabProps) {
  const [backend] = useState(createBackend);
  const [reachable, setReachable] = useState<boolean | null>(hasApi ? null : false);

  useEffect(() => {
    if (!hasApi) return;
    let current = true;
    backend
      .health()
      .then(() => current && setReachable(true))
      .catch(() => current && setReachable(false));
    return () => {
      current = false;
    };
  }, [backend, hasApi]);

  return (
    <>
      <SiteHeader />
      <main className="page stack">
        <h1>Lab: the durable server</h1>
        <p>
          The server edition saves every payment to disk before answering. Here you can watch it take traffic, kill it,
          and watch it come back.
        </p>
        {reachable === null && <p>Looking for the engine…</p>}
        {reachable === false && <Offline hasVideo={hasVideo} />}
        {reachable && <Live backend={backend} />}
      </main>
    </>
  );
}
