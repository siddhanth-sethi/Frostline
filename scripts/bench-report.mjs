// Turns build/bench.txt into web/public/benchmarks.json and docs/BENCHMARKS.md, with the
// machine it was measured on. Nothing here is typed in by hand.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const values = Object.fromEntries(
  readFileSync('build/bench.txt', 'utf8').trim().split('\n').filter((l) => l.includes('=')).map((l) => l.split('=')),
);
const number = (name) => {
  const v = Number(values[name]);
  if (!Number.isFinite(v)) throw new Error(`the benchmark output has no ${name}`);
  return v;
};
const count = (n) => Math.round(n).toLocaleString('en-US');

const [dockerCpus, dockerMemory] = run('docker', ['info', '--format', '{{.NCPU}} {{.MemTotal}}']).split(' ').map(Number);
const gb = (bytes) => `${(bytes / 2 ** 30).toFixed(1)} GB`;
const mac = platform() === 'darwin';
const machine = {
  cpu: cpus()[0].model,
  cores: cpus().length,
  memory: `${gb(totalmem())} memory (${dockerCpus} cores and ${gb(dockerMemory)} given to Docker)`,
  disk: mac ? 'internal SSD, logs on the Docker virtual disk' : 'logs on a Docker volume',
  os: mac ? `macOS ${run('sw_vers', ['-productVersion'])}, Linux containers in Docker Desktop` : `${platform()} ${release()}`,
};
const commit = run('git', ['rev-parse', '--short', 'HEAD']);
const date = new Date().toISOString().slice(0, 10);
const millions = `${number('payments') / 1e6 >= 1 ? Math.round(number('payments') / 1e6) + ' million' : count(number('payments'))}`;

const results = [
  { name: 'Durable ingest, one engine', value: `${count(number('ingest_per_second'))} payments/s`, target: '≥ 50,000/s', met: number('ingest_per_second') >= 50_000 },
  { name: 'Durable ingest, four shards on one machine', value: `${count(number('cluster_per_second'))} payments/s`, target: 'record only' },
  { name: `Recovery of ${millions} payments`, value: `${number('recovery_seconds').toFixed(1)} s`, target: '≤ 15 s', met: number('recovery_seconds') <= 15 },
];
for (const [rule, label] of [['victims_first', 'victims_first'], ['oldest_first', 'oldest_first'], ['proportional', 'proportional']]) {
  results.push({
    name: `Trace, ${label}, p50 / p95 / p99`,
    value: `${number(`${rule}_p50_ms`).toFixed(2)} / ${number(`${rule}_p95_ms`).toFixed(2)} / ${number(`${rule}_p99_ms`).toFixed(2)} ms`,
    ...(rule === 'victims_first' && { target: 'p99 ≤ 5 ms', met: number(`${rule}_p99_ms`) <= 5 }),
  });
}

results.push({ name: 'Ledger memory', value: `${count(number('bytes_per_payment'))} bytes a payment` });

mkdirSync('web/public', { recursive: true });
writeFileSync('web/public/benchmarks.json', `${JSON.stringify({ date, commit, machine, results }, null, 2)}\n`);

const notes = existsSync('docs/bench-notes.md') ? `\n${readFileSync('docs/bench-notes.md', 'utf8')}` : '';
const doc = `# Benchmarks

Written by \`make bench\`. Do not edit the numbers.

- Measured: ${date}, commit ${commit}
- CPU: ${machine.cpu}, ${machine.cores} cores
- Memory: ${machine.memory}
- Disk: ${machine.disk}
- System: ${machine.os}

| Measure | Result | Target | Met |
|---|---|---|---|
${results.map((r) => `| ${r.name} | ${r.value} | ${r.target ?? ''} | ${r.met === undefined ? '' : r.met ? 'yes' : 'no'} |`).join('\n')}

## How each was measured

- **Ingest:** \`loadgen\`, 4 streams, batches of 500, 60 seconds. Every batch is synced to the log before it is answered.
- **Recovery:** a log of ${count(number('recovery_payments'))} simulated payments, counting the opening balances, timed from start to ready, with the state hash checked.
- **Traces:** 1,000 traces per rule on ${count(number('payments'))} simulated payments, counting the opening balances, held in memory. Each reports one payment picked at random from the whole run, the same 1,000 for every rule. Steps taken (median / p99): victims_first ${count(number('victims_first_events_p50'))} / ${count(number('victims_first_events_p99'))}, oldest_first ${count(number('oldest_first_events_p50'))} / ${count(number('oldest_first_events_p99'))}, proportional ${count(number('proportional_events_p50'))} / ${count(number('proportional_events_p99'))}. Traces cut off at the limit of 1,000,000 steps: ${count(number('victims_first_truncated'))}, ${count(number('oldest_first_truncated'))}, ${count(number('proportional_truncated'))}.

## Read these with care

- ${mac ? 'Docker Desktop runs Linux in a virtual machine. A sync there may not force data all the way to the physical disk, so ingest on a real Linux server with its own disk would differ.' : 'Ingest depends heavily on how fast the disk can sync.'}
- The payments are simulated. Real traffic would have other account sizes and busier accounts.
- Measured on one machine, once. Run \`make bench\` to get your own.
${notes}`;
writeFileSync('docs/BENCHMARKS.md', doc);
console.log(results.map((r) => `${r.name}: ${r.value}${r.met === false ? '  (target missed)' : ''}`).join('\n'));
