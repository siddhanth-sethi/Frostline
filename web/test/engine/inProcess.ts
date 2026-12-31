// A stand-in for the Web Worker: the same code and the same WebAssembly, in this process.
import createEngineModule, { type EngineModule } from '../../src/wasm/frostline.js';
import type { WorkerLike } from '../../src/engine/browser.ts';
import { serve } from '../../src/engine/serve.ts';

export function inProcessWorker(load: () => Promise<EngineModule> = createEngineModule): WorkerLike {
  let alive = true;
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => void handle(message),
    terminate: () => {
      alive = false;
    },
  };
  const handle = serve(load, (reply) => {
    if (alive) worker.onmessage?.({ data: reply });
  });
  return worker;
}
