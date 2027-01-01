// Writes web/public/benchmarks.json and docs/BENCHMARKS.md from benchmark output, with the
// machine each part was measured on. Nothing here is typed in by hand.
//   node scripts/bench-report.mjs all      from build/bench.txt and build/trails.txt
//   node scripts/bench-report.mjs trails   keeps the main results, adds build/trails.txt
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';

const mode = process.argv[2] ?? 'all';
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const read = (file) =>
  Object.fromEntries(
    readFileSync(file, 'utf8').trim().split('\n').filter((l) => l.includes('=')).map((l) => l.split('=')),
  );
const count = (n) => Math.round(n).toLocaleString('en-US');
const numberIn = (values, file) => (name) => {
  const v = Number(values[name]);
  if (!Number.isFinite(v)) throw new Error(`${file} has no ${name}`);
  return v;
};
const RULES = ['victims_first', 'oldest_first', 'proportional'];

function thisRun() {
  const [dockerCpus, dockerMemory] = run('docker', ['info', '--format', '{{.NCPU}} {{.MemTotal}}']).split(' ').map(Number);
  const gb = (bytes) => `${(bytes / 2 ** 30).toFixed(1)} GB`;
  const mac = platform() === 'darwin';
  return {
    date: new Date().toISOString().slice(0, 10),
    commit: run('git', ['rev-parse', '--short', 'HEAD']),
    machine: {
      cpu: cpus()[0].model,
      cores: cpus().length,
      memory: `${gb(totalmem())} memory (${dockerCpus} cores and ${gb(dockerMemory)} given to Docker)`,
      disk: mac ? 'internal SSD, logs on the Docker virtual disk' : 'logs on a Docker volume',
      os: mac ? `macOS ${run('sw_vers', ['-productVersion'])}, Linux containers in Docker Desktop` : `${platform()} ${release()}`,
    },
  };
}

// Times under a hundredth of a millisecond need a third decimal to say anything.
const traceRow = (number, rule, prefix, workload, decimals = 2) => ({
  name: `Trace, ${rule}, ${workload}, p50 / p95 / p99`,
  value: ['p50', 'p95', 'p99'].map((p) => number(`${prefix}${rule}_${p}_ms`).toFixed(decimals)).join(' / ') + ' ms',
});

function mainResults() {
  const number = numberIn(read('build/bench.txt'), 'build/bench.txt');
  const millions = `${Math.round(number('payments') / 1e6)} million`;
  const results = [
    { name: 'Durable ingest, one engine', value: `${count(number('ingest_per_second'))} payments/s`, target: '≥ 50,000/s', met: number('ingest_per_second') >= 50_000 },
    { name: 'Durable ingest, four shards on one machine', value: `${count(number('cluster_per_second'))} payments/s`, target: 'record only' },
    { name: `Recovery of ${millions} payments`, value: `${number('recovery_seconds').toFixed(1)} s`, target: '≤ 15 s', met: number('recovery_seconds') <= 15 },
    ...RULES.map((rule) => ({
      ...traceRow(number, rule, '', '20,000 accounts'),
      ...(rule === 'victims_first' && { target: 'p99 ≤ 5 ms', met: number('victims_first_p99_ms') <= 5 }),
    })),
    { name: 'Ledger memory, 20,000 accounts', value: `${count(number('bytes_per_payment'))} bytes a payment` },
  ];
  const detail = {
    payments: number('payments'),
    recoveryPayments: number('recovery_payments'),
    steps: RULES.map((r) => [number(`${r}_events_p50`), number(`${r}_events_p99`)]),
    truncated: RULES.map((r) => number(`${r}_truncated`)),
  };
  return { ...thisRun(), results, detail };
}

function trailResults() {
  const number = numberIn(read('build/trails.txt'), 'build/trails.txt');
  const band = (workload, which) =>
    Object.fromEntries(
      ['ms', 'followed', 'accounts', 'steps', 'us_per_payment'].map((k) => [k, number(`${workload}.${which}_${k}`)]),
    );
  const slow = (workload) => ({
    p50: number(`${workload}.p50_ms`),
    p99: number(`${workload}.p99_ms`),
    typical: band(workload, 'typical'),
    slowest: band(workload, 'slowest'),
  });
  return {
    ...thisRun(),
    payments: number('many_accounts_rules.payments'),
    accounts: number('many_accounts_rules.accounts'),
    few: slow('few_accounts'),
    many: slow('many_accounts'),
    results: [
      ...RULES.map((rule) => traceRow(number, rule, 'many_accounts_rules.', '2 million accounts', 3)),
      { name: 'Ledger memory, 2 million accounts', value: `${count(number('many_accounts_rules.bytes_per_payment'))} bytes a payment` },
    ],
  };
}

const previous = existsSync('web/public/benchmarks.json')
  ? JSON.parse(readFileSync('web/public/benchmarks.json', 'utf8'))
  : null;
const main = mode === 'all' ? mainResults() : previous;
if (!main) throw new Error('run `make bench` first: there are no main results to keep');
const trails = existsSync('build/trails.txt') ? trailResults() : previous?.second;
const data = { ...main, ...(trails && { second: trails }) };
writeFileSync('web/public/benchmarks.json', `${JSON.stringify(data, null, 2)}\n`);

const table = (rows) =>
  [
    '| Measure | Result | Target | Met |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.value} | ${r.target ?? ''} | ${r.met === undefined ? '' : r.met ? 'yes' : 'no'} |`),
  ].join('\n');
const measured = (part) =>
  `Measured ${part.date} at commit ${part.commit} on ${part.machine.cpu}, ${part.machine.cores} cores, ${part.machine.memory}; ${part.machine.disk}; ${part.machine.os}.`;
const d = data.detail;

let doc = `# Benchmarks

Written by \`make bench\` and \`make bench-trails\`. Do not edit the numbers.

## Main results: 10 million payments, 20,000 accounts

${measured(data)}

${table(data.results)}

- **Ingest:** \`loadgen\`, 4 streams, batches of 500, 60 seconds. Every batch is synced to the log before it is answered.
- **Recovery:** a log of ${count(d.recoveryPayments)} simulated payments, counting the opening balances, timed from start to ready, with the state hash checked.
- **Traces:** 1,000 traces per rule on ${count(d.payments)} simulated payments, counting the opening balances, held in memory. Each reports one payment picked at random from the whole run, the same 1,000 for every rule. Steps taken (median / p99): ${RULES.map((r, i) => `${r} ${count(d.steps[i][0])} / ${count(d.steps[i][1])}`).join(', ')}. Traces cut off at the limit of 1,000,000 steps: ${d.truncated.join(', ')}.
`;

if (data.second) {
  const s = data.second;
  const row = (label, w) =>
    `| ${label} | ${w.ms.toFixed(3)} ms | ${count(w.followed)} | ${count(w.accounts)} | ${w.us_per_payment.toFixed(2)} µs |`;
  const slowness = (title, w) => `**${title}.** In this run p50 was ${w.p50.toFixed(3)} ms and p99 ${w.p99.toFixed(3)} ms.

| Traces | Time (median) | Payments followed | Accounts reached | Time per payment followed |
|---|---:|---:|---:|---:|
${row('Typical (the 10% around the median)', w.typical)}
${row('Slowest 1%', w.slowest)}
`;
  doc += `
## What makes a slow trace slow

Every trace in these two runs is \`victims_first\`, the rule with the target. ${measured(s)}

${slowness('10 million payments, 20,000 accounts', s.few)}
${slowness('10 million payments, 2 million accounts', s.many)}
## Second workload: 10 million payments, 2 million accounts

The same 1,000-trace measurement, on ${count(s.payments)} payments (counting opening balances) among ${count(s.accounts)} accounts.

${table(s.results)}
`;
}

doc += `
${existsSync('scripts/bench-notes.md') ? readFileSync('scripts/bench-notes.md', 'utf8').trim() : ''}

## Read these with care

- ${data.machine.os.startsWith('macOS') ? 'Docker Desktop runs Linux in a virtual machine. A sync there may not force data all the way to the physical disk, so ingest on a real Linux server with its own disk would differ.' : 'Ingest depends heavily on how fast the disk can sync.'}
- The payments are simulated. Real traffic would have other account sizes and busier accounts.
- Each was measured on one machine, once. Run \`make bench\` to get your own.
`;
writeFileSync('docs/BENCHMARKS.md', doc);
console.log([...data.results, ...(data.second?.results ?? [])].map((r) => `${r.name}: ${r.value}${r.met === false ? '  (target missed)' : ''}`).join('\n'));
