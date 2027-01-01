// A limit on every build: site JavaScript 250 KB and WebAssembly 400 KB, both gzipped.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = new URL('../web/dist', import.meta.url).pathname;
const files = readdirSync(dist, { recursive: true }).map(String).filter((f) => statSync(join(dist, f)).isFile());
const size = (ext) => files.filter((f) => f.endsWith(ext)).reduce((n, f) => n + gzipSync(readFileSync(join(dist, f))).length, 0);

let failed = false;
for (const [name, ext, limit] of [['JavaScript', '.js', 250_000], ['WebAssembly', '.wasm', 400_000]]) {
  const bytes = size(ext);
  console.log(`${name}: ${(bytes / 1000).toFixed(1)} KB gzipped (limit ${limit / 1000} KB)`);
  if (bytes === 0 || bytes > limit) failed = true;
}
process.exit(failed ? 1 : 0);
