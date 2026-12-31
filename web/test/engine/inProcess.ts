// A stand-in for the Web Worker: the same code and the same WebAssembly, in this process.
import { resolve } from 'node:path';
import createEngineModule, { type EngineModule } from '../../src/wasm/frostline.js';
import type { WorkerLike } from '../../src/engine/browser.ts';
import { serve } from '../../src/engine/serve.ts';

// Name the file: under jsdom the module would look for it at an http address.
const fromDisk = () => createEngineModule({ locateFile: () => resolve('src/wasm/frostline.wasm') });

export function inProcessWorker(load: () => Promise<EngineModule> = fromDisk): WorkerLike {
  let alive = true;
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => void handle(message),
    terminate: () => {
      alive = false;
      void handle({ id: -1, method: 'reset', args: [] }); // stops the simulator's timers
    },
  };
  const handle = serve(load, (reply) => {
    if (alive) worker.onmessage?.({ data: reply });
  });
  return worker;
}
