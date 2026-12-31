// Connects an EngineHost to a message port. Separate from the worker file so tests can run it.
import type { EngineModule } from '../wasm/frostline.js';
import { EngineHost } from './host.ts';
import { EngineError, type Reply, type Request } from './types.ts';

export function serve(load: () => Promise<EngineModule>, post: (r: Reply) => void) {
  const host = load().then((wasm) => new EngineHost(wasm, (stats) => post({ stats })));
  return async ({ id, method, args }: Request): Promise<void> => {
    let engine: EngineHost;
    try {
      engine = await host;
    } catch {
      post({ id, error: 'engine_load_failed' });
      return;
    }
    try {
      post({ id, result: engine.handle(method, args) });
    } catch (e) {
      post({ id, error: e instanceof EngineError ? e.code : 'engine_failed' });
    }
  };
}
