// The server edition from the outside: health, a story, a trace against the shared shape,
// a crash and the recovery. usage: node scripts/server-check.mjs http://127.0.0.1:8787
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const get = async (path) => (await fetch(base + path)).json();
const post = async (path, body) => {
  const res = await fetch(base + path, {
    method: 'POST',
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
};
const check = (ok, what) => {
  if (!ok) throw new Error(`failed: ${what}`);
  console.log(`ok: ${what}`);
};
async function until(what, test, seconds = 120) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    try {
      const value = await test();
      if (value) return value;
    } catch {
      // not up yet
    }
  }
  throw new Error(`timed out waiting for ${what}`);
}

const up = async () => (await get('/api/health')).engine === 'up';
await until('the engine', up);
check(true, '/api/health says up');

check((await post('/api/sim/scenario', { name: 'asha', step: 0 })).status === 200, 'the story loads');
const trace = await post('/api/trace', { rule: 'victims_first', reports: [700000000001] });
const valid = new Ajv({ strict: false }).compile(JSON.parse(readFileSync(new URL('../fixtures/trace.schema.json', import.meta.url))));
check(valid(trace.body), 'the trace matches fixtures/trace.schema.json');
check(trace.body.totals.held === 3000000 && trace.body.totals.balances === 17300000, 'it holds 30,000 of 1,73,000');

const unknown = await post('/api/trace', { rule: 'victims_first', reports: [700000000001, 42] });
check(unknown.status === 404 && unknown.body.error.field === 'reports[1]', 'an unknown payment is named');

check((await post('/api/sim/start', { rate: 2000, accounts: 2000, seed: 7 })).status === 202, 'the simulator starts');
await until('simulated payments', async () => (await get('/api/stats')).payments > 4000);
await post('/api/sim/stop');
const before = await get('/api/stats');

check((await post('/api/demo/crash')).status === 202, 'the crash is accepted');
// A new start time means it really did go down and come back.
const after = await until('recovery', async () => {
  const s = await get('/api/stats');
  return s.state === 'ready' && s.startedMs !== before.startedMs && s;
});
if (before.shards.length) check(after.shards.every((s) => s.state === 'ready'), `all ${after.shards.length} shards are ready`);
check(after.payments === before.payments && after.stateHash === before.stateHash, `all ${after.payments} payments are back`);
check(after.recovery.verified, 'the rebuilt ledger matches the log');

const page = await fetch(`${base}/lab`);
check(page.ok && (await page.text()).includes('<div id="root">'), 'the pages are served');
