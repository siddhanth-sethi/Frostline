// The real gRPC client against a stand-in gRPC server that speaks the same proto.
import { Server, ServerCredentials, status, type handleUnaryCall } from '@grpc/grpc-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { EngineFailure, type Engine } from '../src/engine.ts';
import { failureOf, grpcEngine, loadEngineService } from '../src/grpc.ts';

const seen: Record<string, unknown> = {};
let answer: { code: status; details: string } | null = null;
let server: Server;
let engine: Engine;

const handler =
  (name: string, reply: object): handleUnaryCall<unknown, object> =>
  (call, done) => {
    seen[name] = call.request;
    if (answer) done(answer);
    else done(null, reply);
  };

beforeAll(async () => {
  server = new Server();
  server.addService(loadEngineService().service, {
    addPayments: handler('addPayments', { added: 1, duplicates: 2, rejected: [{ index: 3, reason: 'bad_id' }] }),
    trace: handler('trace', { json: '{}', micros: 4 }),
    getAccount: handler('getAccount', { no: 5, balance: -6, in: 1, out: 7 }),
    getStats: handler('getStats', { state: 'ready', payments: 8, stateHash: 'ff' }),
    simStart: handler('simStart', {}),
    simStop: handler('simStop', {}),
    runScenario: handler('runScenario', { added: 9 }),
    crash: handler('crash', {}),
  });
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p))),
  );
  engine = grpcEngine(`127.0.0.1:${port}`, 2000);
});
afterAll(() => {
  engine.close();
  server.forceShutdown();
});

describe('grpcEngine', () => {
  test('sends each call and reads numbers as numbers', async () => {
    const pay = { id: 700000000001, from: 1, to: 2, amount: 3, ts: 1796096100000 };
    expect(await engine.addPayments([pay])).toEqual({ added: 1, duplicates: 2, rejected: [{ index: 3, reason: 'bad_id' }] });
    expect(seen.addPayments).toMatchObject({ payments: [pay] });
    expect(await engine.trace({ rule: 'proportional', reports: [700000000001], asOf: 12 })).toMatchObject({ json: '{}', micros: 4 });
    expect(seen.trace).toMatchObject({ rule: 'proportional', reports: [700000000001], asOf: 12 });
    expect(await engine.account(5)).toEqual({ no: 5, balance: -6, in: 1, out: 7 });
    expect(await engine.stats()).toMatchObject({ state: 'ready', payments: 8, stateHash: 'ff', shards: [] });
    await engine.simStart({ rate: 1, accounts: 100, seed: 2 });
    expect(seen.simStart).toMatchObject({ rate: 1, accounts: 100, seed: 2 });
    await engine.simStop();
    expect(await engine.scenario('ring', 0)).toMatchObject({ added: 9 });
    await engine.crash();
  });

  test('passes on the engine code and field', async () => {
    answer = { code: status.NOT_FOUND, details: 'unknown_payment:reports[0]' };
    await expect(engine.trace({ rule: 'victims_first', reports: [1] })).rejects.toMatchObject({
      problem: 'refused', code: 'unknown_payment', field: 'reports[0]',
    });
    await expect(engine.crash()).rejects.toBeInstanceOf(EngineFailure);
    answer = { code: status.UNAVAILABLE, details: 'gone' };
    await engine.crash(); // the engine exiting is what a crash looks like
    answer = null;
  });

  test.each([
    [status.INVALID_ARGUMENT, 'too_many_reports', 'refused'],
    [status.PERMISSION_DENIED, 'crashing needs --demo', 'refused'],
    [status.RESOURCE_EXHAUSTED, 'disk', 'full'],
    [status.UNAVAILABLE, 'recovering', 'recovering'],
    [status.UNAVAILABLE, 'connect failed', 'down'],
    [status.DEADLINE_EXCEEDED, '', 'down'],
  ])('status %s (%s) means %s', (code, details, problem) => {
    expect(failureOf({ code, details } as never).problem).toBe(problem);
  });

  test('an engine that is not there is down', async () => {
    const gone = grpcEngine('127.0.0.1:1', 500);
    await expect(gone.stats()).rejects.toMatchObject({ problem: 'down' });
    gone.close();
  });
});
