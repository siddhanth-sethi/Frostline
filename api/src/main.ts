import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { grpcEngine } from './grpc.ts';

const web = fileURLToPath(new URL('../../web/dist', import.meta.url));
const app = buildApp({
  engine: grpcEngine(process.env.ENGINE_ADDR ?? 'localhost:50051'),
  demo: process.env.DEMO_MODE === '1',
  webRoot: existsSync(web) ? web : undefined,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8787) });
console.log(`Frostline API on port ${process.env.PORT ?? 8787}`);
