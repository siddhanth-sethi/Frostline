// Types for the file emcc writes. See engine/wasm/bindings.cpp.
export interface VectorDouble {
  push_back(value: number): void;
  get(index: number): number | undefined;
  size(): number;
  delete(): void;
}

export interface WebEngine {
  add(id: number, from: number, to: number, amount: number, ts: number): number;
  trace(rule: string, reports: VectorDouble, asOf: number): string;
  account(no: number, asOf: number): string;
  stats(): string;
  simStart(accounts: number, seed: number): void;
  simTick(count: number): void;
  runScenario(name: string, step: number): void;
  firstHolds(balance: number, disputed: VectorDouble): VectorDouble;
  reset(): void;
  delete(): void;
}

export interface EngineModule {
  WebEngine: new () => WebEngine;
  VectorDouble: new () => VectorDouble;
}

export default function createEngineModule(options?: object): Promise<EngineModule>;
