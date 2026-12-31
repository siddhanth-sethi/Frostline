// TESTING T11: every route, with a good call, each bad field, and the ways things fail.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ajv } from 'ajv';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { buildApp, type Options } from '../src/app.ts';
import { EngineFailure, type Engine } from '../src/engine.ts';
import { fakeEngine, STATS } from './fake.ts';

const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
function app(options: Partial<Options> = {}) {
  const engine = options.engine ?? fakeEngine();
  const made = buildApp({ ...options, engine });
  apps.push(made);
  return { app: made, engine };
}
const post = (a: ReturnType<typeof buildApp>, url: string, payload?: unknown) =>
  a.inject({ method: 'POST', url, payload: payload as object, headers: { 'content-type': 'application/json' } });

const PAY = { id: 1, from: 10, to: 20, amount: 500, ts: 1 };

describe('every route answers a good call', () => {
  test('health and stats', async () => {
    const { app: a } = app();
    expect((await a.inject('/api/health')).json()).toEqual({ status: 'ok', engine: 'up' });
    expect((await a.inject('/api/stats')).json()).toEqual(STATS);
  });

  test('payments, accounts and trace', async () => {
    const { app: a, engine } = app();
    expect((await post(a, '/api/payments', { payments: [PAY] })).json()).toEqual({ added: 1, duplicates: 0, rejected: [] });
    expect(engine.addPayments).toHaveBeenCalledWith([PAY]);
    expect((await a.inject('/api/accounts/900001')).json()).toEqual({ no: 900001, balance: 1, in: 2, out: 1 });
    const traced = await post(a, '/api/trace', { rule: 'victims_first', reports: [1], asOf: 5 });
    expect(traced.json()).toMatchObject({ micros: 7, totals: { held: 5 } });
    expect(engine.trace).toHaveBeenCalledWith({ rule: 'victims_first', reports: [1], asOf: 5 });
  });

  test('the trace answer matches the shared shape', async () => {
    const { app: a } = app();
    const schema = JSON.parse(readFileSync(new URL('../../fixtures/trace.schema.json', import.meta.url), 'utf8'));
    const valid = new Ajv({ strict: false }).compile(schema);
    expect(valid((await post(a, '/api/trace', { rule: 'victims_first', reports: [1] })).json())).toBe(true);
    expect(valid({ rule: 'victims_first' })).toBe(false);
  });

  test('the simulator and scenarios', async () => {
    const { app: a, engine } = app();
    expect((await post(a, '/api/sim/start', { rate: 9500, accounts: 20000, seed: 42 })).statusCode).toBe(202);
    expect(engine.simStart).toHaveBeenCalledWith({ rate: 9500, accounts: 20000, seed: 42 });
    expect((await a.inject({ method: 'POST', url: '/api/sim/stop' })).statusCode).toBe(202);
    expect(engine.simStop).toHaveBeenCalled();
    expect((await post(a, '/api/sim/scenario', { name: 'asha', step: 0 })).json()).toMatchObject({ added: 9 });
    expect(engine.scenario).toHaveBeenCalledWith('asha', 0);
  });
});

describe('a bad field is named', () => {
  test.each([
    ['/api/payments', {}, 'payments'],
    ['/api/payments', { payments: [] }, 'payments'],
    ['/api/payments', { payments: Array(1001).fill(PAY) }, 'payments'],
    ['/api/payments', { payments: [PAY], more: 1 }, 'more'],
    ['/api/payments', { payments: [{ ...PAY, amount: 0 }] }, 'payments[0].amount'],
    ['/api/payments', { payments: [{ ...PAY, amount: 1.5 }] }, 'payments[0].amount'],
    ['/api/payments', { payments: [PAY, { ...PAY, id: '2' }] }, 'payments[1].id'],
    ['/api/payments', { payments: [{ ...PAY, from: 2 ** 53 }] }, 'payments[0].from'],
    ['/api/payments', { payments: [{ id: 1, from: 1, to: 2, amount: 3 }] }, 'payments[0].ts'],
    ['/api/trace', { reports: [1] }, 'rule'],
    ['/api/trace', { rule: 'newest_first', reports: [1] }, 'rule'],
    ['/api/trace', { rule: 'victims_first' }, 'reports'],
    ['/api/trace', { rule: 'victims_first', reports: [] }, 'reports'],
    ['/api/trace', { rule: 'victims_first', reports: [-1] }, 'reports[0]'],
    ['/api/trace', { rule: 'victims_first', reports: [1], asOf: 'now' }, 'asOf'],
    ['/api/sim/start', { rate: 0, accounts: 200, seed: 1 }, 'rate'],
    ['/api/sim/start', { rate: 1, accounts: 5, seed: 1 }, 'accounts'],
    ['/api/sim/start', { rate: 1, accounts: 200 }, 'seed'],
    ['/api/sim/scenario', { name: 'other', step: 0 }, 'name'],
    ['/api/sim/scenario', { name: 'asha', step: -1 }, 'step'],
  ])('%s %j names %s', async (url, payload, field) => {
    const { app: a, engine } = app();
    const res = await post(a, url, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({ code: 'bad_request', field });
    for (const call of [engine.addPayments, engine.trace, engine.simStart, engine.scenario]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  test.each(['abc', '0', '-1', '1.5', '99999999999999999999'])('account %s is refused', async (no) => {
    const { app: a } = app();
    const res = await a.inject(`/api/accounts/${no}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.field).toBe('no');
  });
});

describe('broken requests', () => {
  test.each(['/api/payments', '/api/trace', '/api/sim/start', '/api/sim/scenario'])(
    '%s with no body or broken JSON',
    async (url) => {
      const { app: a } = app();
      expect((await a.inject({ method: 'POST', url })).statusCode).toBe(400);
      const broken = await post(a, url, '{"rule":');
      expect(broken.statusCode).toBe(400);
      expect(broken.json().error.code).toBe('bad_request');
    },
  );

  test('a body that is too large', async () => {
    const { app: a } = app({ bodyLimit: 100 });
    const res = await post(a, '/api/payments', { payments: [PAY, PAY, PAY] });
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe('bad_request');
  });

  test('an unknown path', async () => {
    const { app: a } = app();
    const res = await a.inject('/api/nothing');
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
    expect((await a.inject('/lab')).statusCode).toBe(404); // no pages to serve
  });
});

describe('when the engine says no', () => {
  const failing = (failure: unknown): Engine => {
    const fail = vi.fn(async () => {
      throw failure;
    });
    return { ...fakeEngine(), trace: fail, stats: fail, addPayments: fail };
  };
  const ask = async (failure: unknown) => {
    const { app: a } = app({ engine: failing(failure) });
    return post(a, '/api/trace', { rule: 'victims_first', reports: [1] });
  };

  test.each([
    [new EngineFailure('refused', 'unknown_payment', 'reports[0]'), 404, 'unknown_payment', 'reports[0]'],
    [new EngineFailure('refused', 'too_many_reports'), 422, 'too_many_reports', 'reports'],
    [new EngineFailure('refused', 'duplicate_report'), 400, 'bad_request', 'reports'],
    [new EngineFailure('down', 'engine_down'), 503, 'engine_down', undefined],
    [new EngineFailure('recovering', 'engine_down'), 503, 'engine_down', undefined],
    [new EngineFailure('full', 'engine_down'), 503, 'engine_down', undefined],
  ])('%o', async (failure, status, code, field) => {
    const res = await ask(failure);
    expect(res.statusCode).toBe(status);
    expect(res.json().error).toMatchObject({ code });
    expect(res.json().error.field).toBe(field);
  });

  test('an unexpected error says nothing about itself', async () => {
    const res = await ask(new Error('secret details'));
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret');
  });

  test('health says down or recovering rather than failing', async () => {
    const down = app({ engine: failing(new EngineFailure('down', 'engine_down')) });
    expect((await down.app.inject('/api/health')).json()).toEqual({ status: 'ok', engine: 'down' });
    expect((await down.app.inject('/api/stats')).statusCode).toBe(503);
    const engine = { ...fakeEngine(), stats: async () => ({ ...STATS, state: 'recovering' }) };
    expect((await app({ engine }).app.inject('/api/health')).json().engine).toBe('recovering');
  });
});

describe('crashing on purpose', () => {
  test('does not exist without demo mode', async () => {
    const { app: a, engine } = app();
    expect((await a.inject({ method: 'POST', url: '/api/demo/crash' })).statusCode).toBe(404);
    expect(engine.crash).not.toHaveBeenCalled();
  });
  test('is accepted with it', async () => {
    const { app: a, engine } = app({ demo: true });
    expect((await a.inject({ method: 'POST', url: '/api/demo/crash' })).statusCode).toBe(202);
    expect(engine.crash).toHaveBeenCalled();
  });
});

test('the stats stream starts, updates, survives the engine going away and closes', async () => {
  const engine = fakeEngine();
  let n = 0;
  engine.stats = vi.fn(async () => {
    if (++n === 3) throw new EngineFailure('down', 'engine_down');
    return { ...STATS, payments: n };
  });
  const { app: a } = app({ engine, statsMs: 20 });
  const address = await a.listen({ port: 0, host: '127.0.0.1' });
  const stop = new AbortController();
  const res = await fetch(`${address}/api/stats/stream`, { signal: stop.signal });
  expect(res.headers.get('content-type')).toBe('text/event-stream');
  const reader = res.body!.getReader();
  let text = '';
  while (text.split('event: stats').length < 5) text += new TextDecoder().decode((await reader.read()).value);
  expect(text).toContain('data: {"state":"ready","payments":1');
  expect(text).toContain('data: {"state":"down"}');
  stop.abort();
  // Once the page has gone, the engine is no longer asked.
  await vi.waitFor(async () => {
    const before = n;
    await new Promise((r) => setTimeout(r, 80));
    expect(n).toBe(before);
  });
});

test('closing the server ends open streams', async () => {
  const { app: a } = app({ statsMs: 20 });
  const address = await a.listen({ port: 0, host: '127.0.0.1' });
  const res = await fetch(`${address}/api/stats/stream`);
  const reader = res.body!.getReader();
  await reader.read();
  await a.close();
  let done = false;
  while (!done) done = (await reader.read()).done;
  expect(done).toBe(true);
});

test('serves the pages, and sends page addresses to them', async () => {
  const root = mkdtempSync(join(tmpdir(), 'frostweb-'));
  writeFileSync(join(root, 'index.html'), '<title>Frostline</title>');
  const { app: a } = app({ webRoot: root });
  expect((await a.inject('/')).body).toContain('Frostline');
  expect((await a.inject('/lab')).body).toContain('Frostline');
  expect((await a.inject('/api/nothing')).statusCode).toBe(404);
});
