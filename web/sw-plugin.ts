// Writes dist/sw.js: a service worker that keeps the whole site so it works offline.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

// Font subsets for scripts the site doesn't use are fetched only if ever needed.
// The copies of index.html for each page aren't needed: offline, every page opens from it.
// The recording is large and only for the Lab page: it is fetched when someone plays it.
export const LEFT_OUT = /(cyrillic|greek|vietnamese)|\.mp4$|^sw\.js$|^og\.png$|^(404|demo|try|proof|check|lab)\.html$/;

function filesUnder(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path, root) : [relative(root, path)];
  });
}

export function serviceWorkerSource(base: string, files: string[], version: string): string {
  const urls = [base, ...files.map((f) => base + f)];
  return `// Written by the build. Do not edit.
const CACHE = 'frostline-${version}';
const FILES = ${JSON.stringify(urls)};
const SHELL = ${JSON.stringify(base + 'index.html')};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // live answers only
  if (request.mode === 'navigate') {
    // Pages come from the network when there is one, so a new version shows at once.
    event.respondWith(fetch(request).catch(() => caches.match(SHELL, { ignoreVary: true })));
    return;
  }
  // A server's Vary header must not turn a kept file into a miss.
  event.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit || fetch(request)));
});
`;
}

export function offline(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'offline',
    apply: 'build',
    configResolved(c) {
      config = c;
    },
    // After every other plugin has written its files.
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        const dist = resolve(config.root, config.build.outDir);
        const files = filesUnder(dist).filter((f) => !LEFT_OUT.test(f)).sort();
        const hash = createHash('sha256');
        for (const f of files) hash.update(f).update(readFileSync(join(dist, f)));
        writeFileSync(join(dist, 'sw.js'), serviceWorkerSource(config.base, files, hash.digest('hex').slice(0, 12)));
      },
    },
  };
}
