// The engine over gRPC (SERVER S3).
import { credentials, loadPackageDefinition, Metadata, status, type ServiceError } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { fileURLToPath } from 'node:url';
import { EngineFailure, type Account, type AddReply, type Engine, type Payment, type Stats, type TraceQuery } from './engine.ts';

export const PROTO = fileURLToPath(new URL('../../engine/proto/frostline.proto', import.meta.url));
export const LOADER = { longs: Number, defaults: true, arrays: true } as const;

export function loadEngineService() {
  const pkg = loadPackageDefinition(loadSync(PROTO, LOADER)) as any;
  return pkg.frostline.v1.Engine;
}

/** Turns a gRPC status into what the API says about it. */
export function failureOf(error: ServiceError): EngineFailure {
  const detail = error.details ?? '';
  const [code, field] = detail.split(':');
  switch (error.code) {
    case status.NOT_FOUND:
    case status.INVALID_ARGUMENT:
    case status.PERMISSION_DENIED:
      return new EngineFailure('refused', code, field);
    case status.RESOURCE_EXHAUSTED:
      return new EngineFailure('full', 'engine_down');
    case status.UNAVAILABLE:
      return new EngineFailure(detail === 'recovering' ? 'recovering' : 'down', 'engine_down');
    default:
      return new EngineFailure('down', 'engine_down');
  }
}

export function grpcEngine(address: string, timeoutMs = 30_000): Engine {
  const Service = loadEngineService();
  const client = new Service(address, credentials.createInsecure(), {
    // Come back quickly after the engine restarts.
    'grpc.initial_reconnect_backoff_ms': 100,
    'grpc.max_reconnect_backoff_ms': 500,
    'grpc.max_receive_message_length': 64 * 1024 * 1024,
  });
  const call = <T>(method: string, request: object): Promise<T> =>
    new Promise((resolve, reject) => {
      const deadline = new Date(Date.now() + timeoutMs);
      client[method](request, new Metadata(), { deadline }, (error: ServiceError | null, reply: T) => {
        if (error) reject(failureOf(error));
        else resolve(reply);
      });
    });

  return {
    addPayments: (payments: Payment[]) => call<AddReply>('addPayments', { payments }),
    trace: (q: TraceQuery) => call('trace', q),
    account: (no) => call<Account>('getAccount', { no }),
    stats: () => call<Stats>('getStats', {}),
    simStart: async (o) => void (await call('simStart', o)),
    simStop: async () => void (await call('simStop', {})),
    scenario: (name, step) => call<AddReply>('runScenario', { name, step }),
    // The engine exits while handling this, so the call ending badly is the sign it worked.
    crash: async () => {
      try {
        await call('crash', {});
      } catch (e) {
        if (!(e instanceof EngineFailure) || e.problem !== 'down') throw e;
      }
    },
    close: () => client.close(),
  };
}
