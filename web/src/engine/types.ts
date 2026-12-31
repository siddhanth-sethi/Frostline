// What the pages know about an engine, whether it runs in this tab or on a server.
export type RuleName = 'victims_first' | 'oldest_first' | 'proportional';
export const RULES: readonly RuleName[] = ['victims_first', 'oldest_first', 'proportional'];
export type ScenarioName = 'asha' | 'ring' | 'official-1' | 'official-2';

/** Every amount is a whole number of paise. */
export interface TracedReport {
  paymentId: number;
  followed: number;
  held: number;
  withdrawn: number;
}
export interface TracedAccount {
  no: number;
  layer: number;
  balance: number;
  received: number;
  stolen: number;
  byReport: number[];
}
export interface TracedPayment {
  id: number;
  from: number;
  to: number;
  amount: number;
  ts: number;
  stolen: number;
  byReport: number[];
}
export interface TraceResult {
  rule: RuleName;
  asOf: number | null;
  reports: TracedReport[];
  accounts: TracedAccount[];
  payments: TracedPayment[];
  totals: { followed: number; held: number; withdrawn: number; balances: number };
  events: number;
  truncated: boolean;
}

export interface Stats {
  // The browser engine uses the first five; the server says ready, recovering or down.
  state: 'idle' | 'loading' | 'running' | 'paused' | 'full' | 'ready' | 'recovering' | 'down';
  payments: number;
  accounts: number;
  perSecond: number;
  stateHash: string;
}

export interface AccountInfo {
  no: number;
  balance: number;
  in: number;
  out: number;
}

/** A payment as [id, from, to, amount in paise, time in ms]. */
export type PaymentTuple = [number, number, number, number, number];

export interface SimOptions {
  rate: number;
  accounts: number;
  seed: number;
}

export interface TraceQuery {
  rule: RuleName;
  reports: number[];
  asOf?: number;
}

export interface TraceBackend {
  kind: 'browser' | 'server';
  startSim(o: SimOptions): Promise<void>;
  stopSim(): Promise<void>;
  onStats(cb: (s: Stats) => void): () => void;
  runScenario(name: ScenarioName, step: number): Promise<void>;
  trace(q: TraceQuery): Promise<TraceResult & { micros: number }>;
  account(no: number): Promise<AccountInfo>;
  reset(): Promise<void>;
}

/** A request the engine refused, with its code, such as unknown_payment. */
export class EngineError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'EngineError';
  }
}

export type Method =
  | 'startSim'
  | 'stopSim'
  | 'runScenario'
  | 'trace'
  | 'account'
  | 'load'
  | 'firstHolds'
  | 'reset';
export interface Request {
  id: number;
  method: Method;
  args: unknown[];
}
export type Reply =
  | { id: number; result: unknown }
  | { id: number; error: string }
  | { stats: Stats };
