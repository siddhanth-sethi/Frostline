import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync, statSync } from 'node:fs';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ServerBackend, type ServerStats } from '../../src/engine/server.ts';
import { EngineError } from '../../src/engine/types.ts';
import { follow, killed } from '../../src/lab/events.ts';
import { RateChart, roundTop } from '../../src/lab/RateChart.tsx';
import { Lab, type LabProps } from '../../src/pages/Lab.tsx';

class FakeEvents {
  static last: FakeEvents | undefined;
  closed = false;
  private listener: (e: { data: string }) => void = () => {};
  constructor(readonly url: string) {
    FakeEvents.last = this;
  }
  addEventListener(_: string, fn: (e: { data: string }) => void) {
    this.listener = fn;
  }
  close() {
    this.closed = true;
  }
  send(stats: object) {
    act(() => this.listener({ data: JSON.stringify(stats) }));
  }
}

const STATS = {
  state: 'ready', payments: 1000, accounts: 5, lsn: 1000, stateHash: 'abc', perSecond: 500, commitP99Ms: 2.25,
  lastTraceMicros: 3, recovery: { payments: 0, millis: 0, tornBytes: 0, verified: true }, shards: [], startedMs: 100,
} as unknown as ServerStats;

const answer = (body: object, ok = true) => ({ ok, json: async () => body });
function api(handler: (path: string, init?: RequestInit) => object = () => ({ engine: 'up' })) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => answer(handler(url, init)));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('EventSource', FakeEvents);
  return fetch;
}
const open = (props: LabProps) =>
  render(
    <MemoryRouter>
      <Lab {...props} />
    </MemoryRouter>,
  );
afterEach(() => {
  vi.unstubAllGlobals();
  FakeEvents.last = undefined;
});
// The page opens the stream in an effect, which can run after its first words are on screen.
const stream = () =>
  waitFor(() => {
    expect(FakeEvents.last).toBeDefined();
    return FakeEvents.last!;
  });

describe('without an engine', () => {
  test('the public site says how to run it, and asks for nothing', () => {
    const fetch = api();
    open({ hasApi: false, hasVideo: false });
    expect(screen.getByText(/runs on your own machine/)).toBeInTheDocument();
    expect(screen.getByText(/make up/)).toBeInTheDocument();
    expect(document.querySelector('video')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  test('shows the recording if there is one', () => {
    open({ hasApi: false, hasVideo: true });
    expect(document.querySelector('video')).toHaveAttribute('src', expect.stringContaining('media/crash.mp4'));
  });

  test('says what the site and this version are, then the recording, then the commands', () => {
    const { container } = open({ hasApi: false, hasVideo: true });
    const sentences = screen.getByText(
      'The website runs the engine in your browser. This is the server version, which saves every payment to disk.',
    );
    const video = container.querySelector('video')!;
    const commands = screen.getByText(/git clone/);
    expect(commands).toHaveTextContent('&& cd Frostline');
    const after = (a: Node, b: Node) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after(sentences, video)).toBeTruthy();
    expect(after(video, commands)).toBeTruthy();
  });

  test('the recording waits to be played, has a still picture and says where and when it was made', () => {
    const { container } = open({ hasApi: false, hasVideo: true });
    const video = container.querySelector('video')!;
    expect(video.controls).toBe(true);
    expect(video).not.toHaveAttribute('autoplay');
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).toHaveAttribute('poster', expect.stringContaining('media/crash.jpg'));
    expect(video).toHaveAccessibleDescription(/A real run on 2 January 2027, on Apple M4.*macOS 15\.5/);
  });

  test('says under the recording why it came back with more than it was killed at', () => {
    const { container } = open({ hasApi: false, hasVideo: true });
    const line = screen.getByText('The count shown at the kill was up to half a second old, so it came back with more.');
    expect(container.querySelector('video')!.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('video')).toHaveAccessibleDescription(/up to half a second old/);
  });

  test('the recording is an MP4 under 5 MB, with its still', () => {
    const video = readFileSync('public/media/crash.mp4');
    expect(video.subarray(4, 8).toString()).toBe('ftyp');
    expect(video.length).toBeLessThan(5_000_000);
    expect(statSync('public/media/crash.jpg').size).toBeGreaterThan(10_000);
  });

  test('says the same when the API does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('refused'))));
    open({ hasApi: true, hasVideo: false });
    expect(await screen.findByText(/runs on your own machine/)).toBeInTheDocument();
  });
});

describe('with an engine', () => {
  test('shows the figures, starts traffic and follows a crash to recovery', async () => {
    const fetch = api();
    const view = open({ hasApi: true, hasVideo: false });
    expect(await screen.findByText('Waiting for the engine…')).toBeInTheDocument();
    const events = await stream();
    expect(events.url).toBe('/api/stats/stream');
    events.send(STATS);
    expect(screen.getByText('Payments saved').nextSibling).toHaveTextContent('1,000');
    expect(screen.getByText('Commit time, p99').nextSibling).toHaveTextContent('2.3 ms');
    expect(screen.getByTestId('hash')).toHaveTextContent('abc');

    fireEvent.click(screen.getByRole('button', { name: 'Start traffic' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop traffic' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crash the engine' }));
    expect(screen.getByText('Killed at 1,000 payments')).toBeInTheDocument();
    // Said with the count it is about, as soon as it is shown.
    expect(screen.getByText('Killed at 1,000 payments').nextSibling).toHaveTextContent(
      'That count is up to half a second old, so the engine can come back with more.',
    );
    expect(fetch).toHaveBeenCalledWith('/api/demo/crash', { method: 'POST' });
    expect(fetch).toHaveBeenCalledWith('/api/sim/stop', { method: 'POST' });
    expect(fetch).toHaveBeenCalledWith('/api/sim/start', expect.objectContaining({ method: 'POST' }));

    events.send(STATS); // the old process has not gone yet
    events.send({ state: 'down' });
    events.send({ state: 'recovering' });
    expect(screen.getByText('The engine is recovering.')).toBeInTheDocument();
    events.send({ ...STATS, payments: 1500, startedMs: 200, recovery: { payments: 1500, millis: 9, tornBytes: 0, verified: true } });
    expect(screen.getByText(/^Back in \d+\.\d s\. 1,500 payments\. Hash matches\.$/)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.split(' ')[0])).toEqual([
      'Back', 'Recovering', 'Killed', 'That',
    ]);
    view.unmount();
    expect(events.closed).toBe(true);
  });

  test('lists shards and reports a failed action', async () => {
    api((url) => (url.endsWith('health') ? { engine: 'up' } : {}));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('health') ? answer({ engine: 'up' }) : answer({ error: { code: 'engine_down' } }, false),
      ),
    );
    open({ hasApi: true, hasVideo: false });
    (await stream()).send({ ...STATS, shards: [{ id: 0, state: 'ready', payments: 7 }] });
    expect(screen.getByRole('table', { name: 'Shards' })).toHaveTextContent('Shard 0ready7');
    fireEvent.click(screen.getByRole('button', { name: 'Start traffic' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not work: engine_down.');
  });
});

test('keeps showing the shards while one of them is away', async () => {
  api();
  open({ hasApi: true, hasVideo: false });
  const events = await stream();
  events.send({ ...STATS, shards: [{ id: 0, state: 'ready', payments: 7 }] });
  events.send({ ...STATS, state: 'recovering', shards: [{ id: 0, state: 'down', payments: 0 }] });
  expect(screen.getByRole('table', { name: 'Shards' })).toHaveTextContent('Shard 0down0');
  expect(screen.getByText('The engine is recovering.')).toBeInTheDocument();
});

describe('ServerBackend', () => {
  test('calls the routes of the HTTP API', async () => {
    const calls: [string, string][] = [];
    api((url, init) => {
      calls.push([init?.method ?? 'GET', url]);
      return { no: 1 };
    });
    const b = new ServerBackend();
    await b.runScenario('asha', 1);
    await b.trace({ rule: 'victims_first', reports: [1] });
    expect(await b.account(5)).toEqual({ no: 1 });
    await b.reset();
    expect(calls).toEqual([
      ['POST', '/api/sim/scenario'],
      ['POST', '/api/trace'],
      ['GET', '/api/accounts/5'],
      ['POST', '/api/sim/stop'],
    ]);
  });

  test('passes on the error code, or engine_down when there is none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer({ error: { code: 'unknown_payment' } }, false)));
    await expect(new ServerBackend().account(1)).rejects.toEqual(new EngineError('unknown_payment'));
    vi.stubGlobal('fetch', vi.fn(async () => answer({}, false)));
    await expect(new ServerBackend().account(1)).rejects.toThrow('engine_down');
  });
});

test('a crash that loses payments or does not verify says so', () => {
  const crash = { at: 0, payments: 100, startedMs: 1, seenDown: true };
  const lost = follow(crash, { state: 'ready', startedMs: 2, payments: 99, recovery: { payments: 99, millis: 1, tornBytes: 0, verified: true } }, 2000);
  expect(lost.lines).toEqual(['Back in 2.0 s. 99 payments. Hash does NOT match.']);
  expect(follow(crash, { state: 'ready', startedMs: 2, payments: 100, recovery: null }, 10).lines[0]).toContain('does NOT');
  expect(killed(10482113)).toBe('Killed at 1,04,82,113 payments');
});

test('the chart scales to its highest value', () => {
  render(<RateChart values={[0, 50, 100]} capacity={3} />);
  expect(screen.getByRole('img')).toHaveAccessibleName('Payments per second, last 60 seconds. Highest 100.');
  expect(document.querySelector('polyline')!.getAttribute('points')).toBe('0.0,120.0 300.0,64.0 600.0,8.0');
});

// The engine can be killed, restarted and ready again between two samples of the stats.
test('a restart nobody saw is still recognised by its new start time', () => {
  const crash = { at: 0, payments: 10, startedMs: 1, seenDown: false };
  const recovery = { payments: 10, millis: 1, tornBytes: 0, verified: true };
  expect(follow(crash, { state: 'ready', startedMs: 1, payments: 10, recovery }, 500).lines).toEqual([]);
  expect(follow(crash, { state: 'ready', startedMs: 2, payments: 10, recovery }, 900)).toEqual({
    crash: null,
    lines: ['Recovering', 'Back in 0.9 s. 10 payments. Hash matches.'],
  });
});

// In a cluster the button kills only the coordinator. No shard replays a log, so the count
// to compare is what is held now, not what was just recovered.
test('a coordinator restart with every payment still held is a match', () => {
  const crash = { at: 0, payments: 40_000, startedMs: 1, seenDown: true };
  const recovery = { payments: 0, millis: 0, tornBytes: 0, verified: true };
  expect(follow(crash, { state: 'ready', startedMs: 2, payments: 40_059, recovery }, 1600).lines).toEqual([
    'Back in 1.6 s. 40,059 payments. Hash matches.',
  ]);
});

test('the chart leaves a gap where the engine did not answer, and lists the values', () => {
  const { container } = render(<RateChart values={[10, 20, null, 30, 40]} capacity={5} />);
  expect([...container.querySelectorAll('polyline')].map((line) => line.getAttribute('points'))).toEqual([
    '0.0,92.0 150.0,64.0',
    '450.0,36.0 600.0,8.0',
  ]);
  expect(container.querySelectorAll('.chart-y span')).toHaveLength(5);
  const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.textContent);
  expect(rows[0]).toBe('0.040');
  expect(rows[2]).toBe('24.0No answer');
});

test('says how the engine is in words, not only in colour', async () => {
  api();
  open({ hasApi: true, hasVideo: false });
  const events = await stream();
  events.send(STATS);
  expect(screen.getByText('The engine is ready.').closest('.notice')).toHaveAttribute('data-tone', 'good');
  events.send({ state: 'down' });
  expect(screen.getByText('The engine is down.').closest('.notice')).toHaveAttribute('data-tone', 'bad');
});

test('the chart ends on a round number that four equal steps reach', () => {
  expect([0, 3, 40, 100, 9898, 10_001].map(roundTop)).toEqual([4, 4, 40, 100, 10_000, 20_000]);
});
