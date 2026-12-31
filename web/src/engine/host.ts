// The browser engine and its simulator clock. Runs inside the Web Worker.
import type { EngineModule, VectorDouble, WebEngine } from '../wasm/frostline.js';
import {
  EngineError,
  type Method,
  type PaymentTuple,
  type SimOptions,
  type Stats,
  type TraceQuery,
} from './types.ts';

export const PRELOAD = 200_000;
export const MAX_PAYMENTS = 1_000_000;
const PRELOAD_CHUNK = 20_000;
const TICK_MS = 50;
const STATS_MS = 250;

export class EngineHost {
  private readonly engine: WebEngine;
  private simStarted = false;
  private preloaded = 0;
  private rate = 0;
  private owed = 0;
  private state: Stats['state'] = 'idle';
  private timers: ReturnType<typeof setInterval>[] = [];
  private recent: { at: number; count: number }[] = [];

  constructor(
    private readonly wasm: EngineModule,
    private readonly emit: (s: Stats) => void,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.engine = new wasm.WebEngine();
  }

  handle(method: Method, args: unknown[]): unknown {
    switch (method) {
      case 'startSim':
        return this.startSim(args[0] as SimOptions);
      case 'stopSim':
        return this.stopSim();
      case 'runScenario':
        this.engine.runScenario(args[0] as string, args[1] as number);
        return this.sendStats();
      case 'trace':
        return this.trace(args[0] as TraceQuery);
      case 'account':
        return JSON.parse(this.engine.account(args[0] as number, -1));
      case 'load':
        for (const p of args[0] as PaymentTuple[]) this.engine.add(...p);
        return this.sendStats();
      case 'firstHolds':
        return this.firstHolds(args[0] as number, args[1] as number[]);
      case 'reset':
        return this.reset();
    }
  }

  private startSim(o: SimOptions): void {
    this.stopTimers();
    this.rate = o.rate;
    if (!this.simStarted) {
      this.engine.simStart(o.accounts, o.seed);
      this.simStarted = true;
      this.preloaded = 0;
    }
    this.state = this.preloaded < PRELOAD ? 'loading' : 'running';
    this.timers = [setInterval(() => this.tick(), TICK_MS), setInterval(() => this.sendStats(), STATS_MS)];
    this.sendStats();
  }

  private stopSim(): void {
    this.stopTimers();
    if (this.state !== 'idle' && this.state !== 'full') this.state = 'paused';
    this.sendStats();
  }

  // Preloads in chunks so the worker keeps answering, then keeps to the asked rate.
  private tick(): void {
    const room = MAX_PAYMENTS - this.payments();
    let count: number;
    if (this.preloaded < PRELOAD) {
      count = Math.min(PRELOAD_CHUNK, PRELOAD - this.preloaded);
      this.preloaded += count;
    } else {
      this.owed += (this.rate * TICK_MS) / 1000;
      count = Math.floor(this.owed);
      this.owed -= count;
    }
    this.engine.simTick(Math.max(0, Math.min(count, room)));
    this.recent.push({ at: this.now(), count });
    if (this.state === 'loading' && this.preloaded >= PRELOAD) {
      this.state = 'running';
      this.sendStats();
    }
    if (count >= room) {
      this.state = 'full';
      this.stopTimers();
      this.sendStats();
    }
  }

  private trace(q: TraceQuery): unknown {
    const reports = this.vector(q.reports);
    try {
      const asOf = q.asOf ?? -1;
      const started = this.now();
      let answer = this.engine.trace(q.rule, reports, asOf);
      // Browser clocks are coarse, so repeat until 5 ms have passed and take the average.
      let runs = 1;
      while (runs < 1000 && this.now() - started < 5) {
        answer = this.engine.trace(q.rule, reports, asOf);
        runs++;
      }
      const micros = Math.max(1, Math.round(((this.now() - started) * 1000) / runs));
      const result = JSON.parse(answer);
      if (result.error) throw new EngineError(result.error);
      return { ...result, micros };
    } finally {
      reports.delete();
    }
  }

  private firstHolds(balance: number, disputed: number[]): number[] {
    const amounts = this.vector(disputed);
    const holds = this.engine.firstHolds(balance, amounts);
    const out = Array.from({ length: holds.size() }, (_, i) => holds.get(i)!);
    holds.delete();
    amounts.delete();
    return out;
  }

  private reset(): void {
    this.stopTimers();
    this.engine.reset();
    this.simStarted = false;
    this.preloaded = 0;
    this.owed = 0;
    this.recent = [];
    this.state = 'idle';
    this.sendStats();
  }

  private vector(values: number[]): VectorDouble {
    const v = new this.wasm.VectorDouble();
    for (const x of values) v.push_back(x);
    return v;
  }

  private payments(): number {
    return JSON.parse(this.engine.stats()).payments;
  }

  private sendStats(): void {
    const cutoff = this.now() - 1000;
    this.recent = this.recent.filter((r) => r.at > cutoff);
    const perSecond = this.state === 'running' ? this.recent.reduce((n, r) => n + r.count, 0) : 0;
    this.emit({ ...JSON.parse(this.engine.stats()), state: this.state, perSecond });
  }

  private stopTimers(): void {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }
}
