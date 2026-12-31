// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BrowserBackend, type WorkerLike } from '../../src/engine/browser.ts';
import { EngineHost, MAX_PAYMENTS, PRELOAD } from '../../src/engine/host.ts';
import { EngineError, type Stats } from '../../src/engine/types.ts';
import createEngineModule from '../../src/wasm/frostline.js';
import { inProcessWorker } from './inProcess.ts';

const backends: BrowserBackend[] = [];
function backend(worker: () => WorkerLike = () => inProcessWorker()) {
  const b = new BrowserBackend(worker);
  backends.push(b);
  return b;
}
afterEach(() => {
  backends.splice(0).forEach((b) => b.dispose());
  vi.useRealTimers();
});

describe('BrowserBackend', () => {
  test('runs a story and traces it, with the time the trace took', async () => {
    const b = backend();
    await b.runScenario('asha', 0);
    const r = await b.trace({ rule: 'victims_first', reports: [700000000001] });
    expect(r.totals).toEqual({ followed: 5000000, held: 3000000, withdrawn: 2000000, balances: 17300000 });
    expect(r.micros).toBeGreaterThan(0);
    expect(await b.account(900003)).toEqual({ no: 900003, balance: 890000, in: 1890000, out: 1000000 });
    expect(await b.firstHolds(1000, [600, 600])).toEqual([600, 400]);
  });

  test('passes on the engine error code', async () => {
    const b = backend();
    await expect(b.trace({ rule: 'victims_first', reports: [1] })).rejects.toEqual(new EngineError('unknown_payment'));
    await expect(b.trace({ rule: 'victims_first', reports: [] })).rejects.toThrow('no_reports');
  });

  test('says so when the engine cannot load', async () => {
    const b = backend(() => inProcessWorker(() => Promise.reject(new Error('no wasm'))));
    await expect(b.runScenario('asha', 0)).rejects.toThrow('engine_load_failed');
  });

  test('says the same when no worker can be started at all', async () => {
    const b = backend(() => {
      throw new ReferenceError('Worker is not defined');
    });
    await expect(b.reset()).rejects.toThrow('engine_load_failed');
  });

  test('fails every waiting call if the worker itself breaks', async () => {
    const worker: WorkerLike = { onmessage: null, onerror: null, postMessage: () => {}, terminate: () => {} };
    const b = backend(() => worker);
    const waiting = b.account(1);
    worker.onerror?.(new Error('boom'));
    await expect(waiting).rejects.toThrow('engine_load_failed');
    await expect(b.reset()).rejects.toThrow('engine_load_failed');
  });

  test('stops listening to stats and ignores replies nobody waits for', async () => {
    const b = backend();
    const seen: Stats[] = [];
    const off = b.onStats((s) => seen.push(s));
    await b.runScenario('asha', 1);
    expect(seen.at(-1)).toMatchObject({ state: 'idle', payments: 5, accounts: 5 });
    off();
    await b.runScenario('asha', 0);
    expect(seen.at(-1)!.payments).toBe(5);
  });
});

describe('EngineHost', () => {
  async function host() {
    vi.useFakeTimers();
    const seen: Stats[] = [];
    let clock = 0;
    const h = new EngineHost(await createEngineModule(), (s) => seen.push(s), () => clock);
    const advance = (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        clock += 50;
        vi.advanceTimersByTime(50);
      }
    };
    return { h, seen, advance, last: () => seen.at(-1)! };
  }

  test('preloads 200,000 payments, then adds rate / 20 every 50 ms', async () => {
    const { h, advance, last } = await host();
    h.handle('startSim', [{ rate: 9500, accounts: 20000, seed: 42 }]);
    expect(last().state).toBe('loading');
    advance(500);
    expect(last().state).toBe('running');
    const loaded = last().payments;
    expect(loaded).toBeGreaterThanOrEqual(PRELOAD);
    advance(2000);
    expect(last().payments - loaded).toBeGreaterThan(18_000);
    expect(last().payments - loaded).toBeLessThanOrEqual(19_600);
    expect(last().perSecond).toBeGreaterThan(8_000);
    h.handle('stopSim', []);
    const paused = last();
    expect(paused.state).toBe('paused');
    advance(1000);
    expect(last()).toBe(paused);
    h.handle('startSim', [{ rate: 9500, accounts: 20000, seed: 42 }]);
    expect(last().state).toBe('running');
    h.handle('reset', []);
    expect(last()).toMatchObject({ state: 'idle', payments: 0 });
  });

  test('pauses at a million payments and says so, and reset frees them', async () => {
    const { h, advance, last } = await host();
    h.handle('startSim', [{ rate: 2_000_000, accounts: 20000, seed: 42 }]);
    advance(1200);
    expect(last().state).toBe('full');
    expect(last().payments).toBeGreaterThanOrEqual(MAX_PAYMENTS - 1);
    expect(last().payments).toBeLessThanOrEqual(MAX_PAYMENTS);
    h.handle('stopSim', []);
    expect(last().state).toBe('full');
    h.handle('reset', []);
    expect(last().payments).toBe(0);
  }, 60_000);
});
