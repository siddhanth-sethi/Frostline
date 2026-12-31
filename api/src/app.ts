// The HTTP API (SERVER S5). It also serves the web pages, so everything is one origin.
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { EngineFailure, type Engine } from './engine.ts';

export interface Options {
  engine: Engine;
  demo?: boolean;
  /** The built web pages, if they are to be served. */
  webRoot?: string;
  statsMs?: number;
  bodyLimit?: number;
}

const SAFE = Number.MAX_SAFE_INTEGER;
const positive = { type: 'integer', minimum: 1, maximum: SAFE } as const;
const object = (properties: object, required: string[] = Object.keys(properties)) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
});

const payment = object({ id: positive, from: positive, to: positive, amount: positive, ts: { type: 'integer', minimum: -SAFE, maximum: SAFE } });
const schemas = {
  payments: object({ payments: { type: 'array', minItems: 1, maxItems: 1000, items: payment } }),
  trace: object(
    {
      rule: { type: 'string', enum: ['victims_first', 'oldest_first', 'proportional'] },
      // The engine counts them: too many has its own code.
      reports: { type: 'array', minItems: 1, items: positive },
      asOf: { type: 'integer', minimum: 0, maximum: SAFE },
    },
    ['rule', 'reports'],
  ),
  simStart: object({
    rate: { type: 'integer', minimum: 1, maximum: 100_000 },
    accounts: { type: 'integer', minimum: 100, maximum: 1_000_000 },
    seed: { type: 'integer', minimum: 0, maximum: SAFE },
  }),
  scenario: object({
    name: { type: 'string', enum: ['asha', 'ring', 'official-1', 'official-2'] },
    step: { type: 'integer', minimum: 0, maximum: 10 },
  }),
};

const body = (code: string, message: string, field?: string) => ({ error: { code, message, ...(field && { field }) } });

/** "/payments/0/amount" -> "payments[0].amount". */
function fieldOf(error: NonNullable<FastifyError['validation']>[number]): string | undefined {
  const extra = (error.params as { missingProperty?: string; additionalProperty?: string }) ?? {};
  const path = [...error.instancePath.split('/').slice(1), extra.missingProperty ?? extra.additionalProperty];
  const name = path
    .filter((p): p is string => !!p)
    .reduce((out, part) => (/^\d+$/.test(part) ? `${out}[${part}]` : out ? `${out}.${part}` : part), '');
  return name || undefined;
}

export function buildApp(options: Options): FastifyInstance {
  const { engine, demo = false, statsMs = 500 } = options;
  const app = Fastify({
    bodyLimit: options.bodyLimit ?? 256 * 1024,
    // Say what is wrong rather than quietly fixing it.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
  });

  app.setErrorHandler((error: FastifyError | EngineFailure, _request, reply) => {
    if (error instanceof EngineFailure) {
      if (error.problem === 'refused') {
        if (error.code === 'unknown_payment') {
          return reply.status(404).send(body('unknown_payment', 'There is no payment with that id.', error.field));
        }
        if (error.code === 'too_many_reports') {
          return reply.status(422).send(body('too_many_reports', 'A trace takes at most 64 reports.', 'reports'));
        }
        return reply.status(400).send(body('bad_request', error.code, error.field ?? 'reports'));
      }
      const why = {
        full: 'The engine could not save the batch.',
        recovering: 'The engine is recovering.',
        down: 'The engine cannot be reached.',
      }[error.problem];
      return reply.status(503).send(body('engine_down', why));
    }
    if (error.validation) {
      const first = error.validation[0];
      return reply.status(400).send(body('bad_request', `${first.instancePath || 'body'} ${first.message}`, fieldOf(first)));
    }
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.status(status).send(body('bad_request', error.message));
    return reply.status(500).send(body('internal', 'Something went wrong.'));
  });

  app.get('/api/health', async () => {
    try {
      const { state } = await engine.stats();
      return { status: 'ok', engine: state === 'ready' ? 'up' : 'recovering' };
    } catch {
      return { status: 'ok', engine: 'down' };
    }
  });

  app.get('/api/stats', () => engine.stats());

  // Server-sent events: one `stats` event every half second until the page goes away.
  const streams = new Set<() => void>();
  app.get('/api/stats/stream', (request, reply) => {
    reply.hijack();
    const out = reply.raw;
    out.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    let busy = false;
    const send = async () => {
      if (busy) return;
      busy = true;
      let stats: object;
      try {
        stats = await engine.stats();
      } catch {
        stats = { state: 'down' };
      }
      if (!out.writableEnded) out.write(`event: stats\ndata: ${JSON.stringify(stats)}\n\n`);
      busy = false;
    };
    void send();
    const timer = setInterval(() => void send(), statsMs);
    const stop = () => {
      clearInterval(timer);
      streams.delete(stop);
      out.end();
    };
    streams.add(stop);
    request.raw.on('close', stop);
  });
  app.addHook('preClose', async () => streams.forEach((stop) => stop()));

  app.post('/api/payments', { schema: { body: schemas.payments } }, (request) =>
    engine.addPayments((request.body as { payments: Parameters<Engine['addPayments']>[0] }).payments),
  );

  app.get('/api/accounts/:no', (request, reply) => {
    const text = (request.params as { no: string }).no;
    const no = Number(text);
    if (!/^\d+$/.test(text) || no < 1 || no > SAFE) {
      return reply.status(400).send(body('bad_request', 'An account is a positive whole number.', 'no'));
    }
    return engine.account(no);
  });

  app.post('/api/trace', { schema: { body: schemas.trace } }, async (request) => {
    const { json, micros } = await engine.trace(request.body as Parameters<Engine['trace']>[0]);
    return { ...JSON.parse(json), micros };
  });

  app.post('/api/sim/start', { schema: { body: schemas.simStart } }, async (request, reply) => {
    await engine.simStart(request.body as Parameters<Engine['simStart']>[0]);
    return reply.status(202).send({});
  });
  app.post('/api/sim/stop', async (_request, reply) => {
    await engine.simStop();
    return reply.status(202).send({});
  });
  app.post('/api/sim/scenario', { schema: { body: schemas.scenario } }, (request) => {
    const { name, step } = request.body as { name: string; step: number };
    return engine.scenario(name, step);
  });

  // Without demo mode the route does not exist at all.
  if (demo) {
    app.post('/api/demo/crash', async (_request, reply) => {
      await engine.crash();
      return reply.status(202).send({});
    });
  }

  if (options.webRoot) app.register(fastifyStatic, { root: options.webRoot });
  app.setNotFoundHandler((request, reply) => {
    // Page addresses such as /lab are handled by the pages themselves.
    if (options.webRoot && request.method === 'GET' && !request.url.startsWith('/api/')) {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send(body('not_found', 'There is nothing at this address.'));
  });

  return app;
}
