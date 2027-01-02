// The real engine, compiled to WebAssembly, asked about one case at a time.
import type { EngineModule } from '../wasm/frostline.js';
import type { TraceResult } from '../engine/types.ts';
import type { Tracer } from './compare.ts';
import type { Case } from './random.ts';

export function wasmTracer(wasm: EngineModule): Tracer {
  const engine = new wasm.WebEngine();
  let loaded: Case | null = null;
  return (c, rule) => {
    if (loaded !== c) {
      engine.reset();
      for (const p of c.payments) {
        if (engine.add(p.id, p.from, p.to, p.amount, p.ts) !== 0) throw new Error(`the engine refused payment ${p.id}`);
      }
      loaded = c;
    }
    const reports = new wasm.VectorDouble();
    try {
      for (const id of c.reports) reports.push_back(id);
      const result = JSON.parse(engine.trace(rule, reports, c.asOf ?? -1)) as TraceResult & { error?: string };
      if (result.error) throw new Error(result.error);
      return result;
    } finally {
      reports.delete();
    }
  };
}
