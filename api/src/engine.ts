// What the API needs from the engine. The real one speaks gRPC; tests use a fake.
export interface Payment {
  id: number;
  from: number;
  to: number;
  amount: number;
  ts: number;
}
export interface AddReply {
  added: number;
  duplicates: number;
  rejected: { index: number; reason: string }[];
}
export interface TraceQuery {
  rule: string;
  reports: number[];
  asOf?: number;
}
export interface Account {
  no: number;
  balance: number;
  in: number;
  out: number;
}
export interface Stats {
  state: string;
  payments: number;
  accounts: number;
  lsn: number;
  stateHash: string;
  perSecond: number;
  commitP99Ms: number;
  lastTraceMicros: number;
  recovery: { payments: number; millis: number; tornBytes: number; verified: boolean } | null;
  shards: { id: number; state: string; payments: number }[];
  startedMs: number;
}

export interface Engine {
  addPayments(payments: Payment[]): Promise<AddReply>;
  /** The trace as JSON, already text, and how long the engine took. */
  trace(query: TraceQuery): Promise<{ json: string; micros: number }>;
  account(no: number): Promise<Account>;
  stats(): Promise<Stats>;
  simStart(o: { rate: number; accounts: number; seed: number }): Promise<void>;
  simStop(): Promise<void>;
  scenario(name: string, step: number): Promise<AddReply>;
  crash(): Promise<void>;
  close(): void;
}

export type EngineProblem = 'down' | 'recovering' | 'full' | 'refused';

/** `code` is the engine's own word for it, such as unknown_payment. */
export class EngineFailure extends Error {
  // Written out in full: Node runs this file by removing the types, and nothing else.
  readonly problem: EngineProblem;
  readonly code: string;
  readonly field?: string;

  constructor(problem: EngineProblem, code: string, field?: string) {
    super(code);
    this.name = 'EngineFailure';
    this.problem = problem;
    this.code = code;
    this.field = field;
  }
}
