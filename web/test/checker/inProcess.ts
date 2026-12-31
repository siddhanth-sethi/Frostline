// The parsing worker's code, run in this process.
import type { ParserWorker } from '../../src/checker/client.ts';
import { serveChecker } from '../../src/checker/serve.ts';

export function inProcessParser(): ParserWorker {
  let alive = true;
  const worker: ParserWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => void handle(message),
    terminate: () => {
      alive = false;
    },
  };
  const handle = serveChecker((reply) => {
    if (alive) worker.onmessage?.({ data: reply });
  });
  return worker;
}
