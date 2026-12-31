// The same backend interface, answered by the server edition's API. Only /lab uses it.
import {
  EngineError,
  type AccountInfo,
  type ScenarioName,
  type SimOptions,
  type Stats,
  type TraceBackend,
  type TraceQuery,
  type TraceResult,
} from './types.ts';

export interface ServerStats extends Stats {
  lsn: number;
  commitP99Ms: number;
  lastTraceMicros: number;
  recovery: { payments: number; millis: number; tornBytes: number; verified: boolean } | null;
  shards: { id: number; state: string; payments: number }[];
  /** A new value means the engine has restarted. */
  startedMs: number;
}

export class ServerBackend implements TraceBackend {
  readonly kind = 'server';

  constructor(private readonly base = '/api') {}

  private async send<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
    const res = await fetch(this.base + path, {
      method,
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const json = await res.json();
    if (!res.ok) throw new EngineError(json.error?.code ?? 'engine_down');
    return json as T;
  }

  health(): Promise<{ engine: 'up' | 'recovering' | 'down' }> {
    return this.send('/health');
  }
  async startSim(o: SimOptions): Promise<void> {
    await this.send('/sim/start', o);
  }
  async stopSim(): Promise<void> {
    await this.send('/sim/stop', undefined, 'POST');
  }
  /** Server-sent events; the browser reconnects by itself. */
  onStats(cb: (s: ServerStats) => void): () => void {
    const events = new EventSource(`${this.base}/stats/stream`);
    events.addEventListener('stats', (e) => cb(JSON.parse((e as MessageEvent).data)));
    return () => events.close();
  }
  async runScenario(name: ScenarioName, step: number): Promise<void> {
    await this.send('/sim/scenario', { name, step });
  }
  trace(q: TraceQuery): Promise<TraceResult & { micros: number }> {
    return this.send('/trace', q);
  }
  account(no: number): Promise<AccountInfo> {
    return this.send(`/accounts/${no}`);
  }
  /** A server keeps its log; all there is to reset is the simulator. */
  reset(): Promise<void> {
    return this.stopSim();
  }
  async crash(): Promise<void> {
    await this.send('/demo/crash', undefined, 'POST');
  }
}
