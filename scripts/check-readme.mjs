// The README's links work, the files it names exist, and its benchmark table
// matches benchmarks.json. usage: node scripts/check-readme.mjs [--external] [--write]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const START = '<!-- benchmarks: written from web/public/benchmarks.json -->';
const END = '<!-- end benchmarks -->';
const data = JSON.parse(readFileSync('web/public/benchmarks.json', 'utf8'));
const rows = (results) => [
  '| Measure | Result | Target |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.value} | ${r.target ?? ''}${r.met === false ? ' (missed)' : ''} |`),
];
const where = (part) =>
  `Measured ${part.date} at commit ${part.commit} on ${part.machine.cpu}, ${part.machine.cores} cores, ` +
  `${part.machine.memory}; ${part.machine.disk}; ${part.machine.os}.`;
const table = [
  ...rows(data.results),
  '',
  where(data),
  ...(data.second ? ['', 'A second workload, with 10 million payments across 2 million accounts:', '', ...rows(data.second.results), '', where(data.second)] : []),
].join('\n');

let readme = readFileSync('README.md', 'utf8');
const from = readme.indexOf(START);
const to = readme.indexOf(END);
if (from < 0 || to < from) throw new Error('README.md has no benchmark markers');
if (process.argv.includes('--write')) {
  readme = `${readme.slice(0, from + START.length)}\n${table}\n${readme.slice(to)}`;
  writeFileSync('README.md', readme);
}

const problems = [];
const current = readme.slice(readme.indexOf(START) + START.length, readme.indexOf(END)).trim();
if (current !== table) problems.push('the benchmark table differs from web/public/benchmarks.json');

// Markdown links, and the files that pictures written as HTML point at.
const links = [...readme.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset)="([^"\s]+)"/g)].map((m) => m[1] ?? m[2]);
// Paths written as code, such as `engine/src/trace.cpp`.
const named = [...readme.matchAll(/`((?:[\w.-]+\/)+[\w.-]+\.\w+)`/g)].map((m) => m[1]);
for (const path of [...links.filter((l) => !/^(https?:|#|mailto:)/.test(l)), ...named]) {
  if (!existsSync(path.split('#')[0])) problems.push(`no such file: ${path}`);
}

if (process.argv.includes('--external')) {
  for (const url of new Set(links.filter((l) => /^https?:/.test(l)))) {
    if (url.startsWith('http://localhost')) continue;
    let status = 'no answer';
    for (let attempt = 0; attempt < 3 && status !== 200; attempt++) {
      try {
        status = (await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000) })).status;
      } catch (e) {
        status = e.message;
      }
    }
    if (status !== 200) problems.push(`link ${url}: ${status}`);
    else console.log(`ok ${url}`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`README.md: ${links.length} links and ${named.length} named files checked`);
