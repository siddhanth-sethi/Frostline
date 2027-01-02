// Runs the random checks for whoever asks over a message port. Separate from the worker file
// so that tests can run it.
import type { EngineModule } from '../wasm/frostline.js';
import { runChecks, type Progress } from './compare.ts';
import { wasmTracer } from './engine.ts';
import { randomCase } from './random.ts';

export interface CheckRequest {
  seed: number;
  count: number;
}
export type CheckReply = Progress | { error: string };

export function serveChecks(load: () => Promise<EngineModule>, post: (reply: CheckReply) => void) {
  return async ({ seed, count }: CheckRequest): Promise<void> => {
    let wasm: EngineModule;
    try {
      wasm = await load();
    } catch {
      post({ error: 'engine_load_failed' });
      return;
    }
    try {
      runChecks(wasmTracer(wasm), (i) => randomCase(seed, i), count, post);
    } catch {
      post({ error: 'engine_failed' });
    }
  };
}
