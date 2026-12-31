// The engine running in a Web Worker in this tab. Nothing leaves the page.
import {
  EngineError,
  type AccountInfo,
  type Method,
  type PaymentTuple,
  type Reply,
  type Request,
  type ScenarioName,
  type SimOptions,
  type Stats,
  type TraceBackend,
  type TraceQuery,
  type TraceResult,
} from './types.ts';

export interface WorkerLike {
  postMessage(message: Request): void;
  onmessage: ((e: { data: Reply }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate(): void;
}

const startWorker = (): WorkerLike =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

export class BrowserBackend implements TraceBackend {
  readonly kind = 'browser';
  private readonly worker: WorkerLike;
  private readonly listeners = new Set<(s: Stats) => void>();
  private readonly waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private nextId = 1;
  private broken = false;

  constructor(create: () => WorkerLike = startWorker) {
    try {
      this.worker = create();
    } catch {
      // A browser without workers: the same as an engine that would not load.
      this.broken = true;
      this.worker = { postMessage: () => {}, terminate: () => {}, onmessage: null, onerror: null };
    }
    this.worker.onmessage = ({ data }) => this.receive(data);
    this.worker.onerror = () => {
      this.broken = true;
      this.failAll('engine_load_failed');
    };
  }

  startSim(o: SimOptions): Promise<void> {
    return this.call('startSim', o);
  }
  stopSim(): Promise<void> {
    return this.call('stopSim');
  }
  onStats(cb: (s: Stats) => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  runScenario(name: ScenarioName, step: number): Promise<void> {
    return this.call('runScenario', name, step);
  }
  trace(q: TraceQuery): Promise<TraceResult & { micros: number }> {
    return this.call('trace', q);
  }
  account(no: number): Promise<AccountInfo> {
    return this.call('account', no);
  }
  /** Adds hand-made payments, for the small ledgers the pages build themselves. */
  load(payments: PaymentTuple[]): Promise<void> {
    return this.call('load', payments);
  }
  firstHolds(balance: number, disputed: number[]): Promise<number[]> {
    return this.call('firstHolds', balance, disputed);
  }
  reset(): Promise<void> {
    return this.call('reset');
  }

  /** Stops the worker and frees its memory. */
  dispose(): void {
    this.worker.terminate();
    this.failAll('engine_stopped');
    this.listeners.clear();
  }

  private call<T>(method: Method, ...args: unknown[]): Promise<T> {
    if (this.broken) return Promise.reject(new EngineError('engine_load_failed'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage({ id, method, args });
    });
  }

  private receive(reply: Reply): void {
    if ('stats' in reply) {
      this.listeners.forEach((cb) => cb(reply.stats));
      return;
    }
    const waiter = this.waiting.get(reply.id);
    if (!waiter) return;
    this.waiting.delete(reply.id);
    if ('error' in reply) waiter.reject(new EngineError(reply.error));
    else waiter.resolve(reply.result);
  }

  private failAll(code: string): void {
    this.waiting.forEach(({ reject }) => reject(new EngineError(code)));
    this.waiting.clear();
  }
}
