// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { LEFT_OUT, serviceWorkerSource } from '../sw-plugin.ts';

// Runs the generated worker against a small stand-in for the browser's cache.
function start(offline = false) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const stored = new Set<string>();
  const caches = {
    open: async () => ({ addAll: async (urls: string[]) => urls.forEach((u) => stored.add(u)) }),
    keys: async () => ['frostline-old', 'frostline-v1'],
    delete: vi.fn(async () => true),
    // Like a server that sends Vary: Origin, only an ignoreVary match finds the file.
    match: async (key: string | { url: string }, options?: { ignoreVary?: boolean }) => {
      if (!options?.ignoreVary) return undefined;
      const url = typeof key === 'string' ? key : new URL(key.url).pathname;
      return stored.has(url) ? `cached ${url}` : undefined;
    },
  };
  const fetch = vi.fn(async () => {
    if (offline) throw new Error('offline');
    return 'from the network';
  });
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
    location: { origin: 'https://site.example' },
  };
  new Function('self', 'caches', 'fetch', serviceWorkerSource('/p/', ['index.html', 'assets/a.js'], 'v1'))(self, caches, fetch);
  const run = async (type: string, extra: object = {}) => {
    let waited: unknown;
    handlers[type]({ ...extra, waitUntil: (p: unknown) => (waited = p), respondWith: (p: unknown) => (waited = p) });
    return waited;
  };
  const get = (path: string, mode = 'cors', method = 'GET', origin = self.location.origin) =>
    run('fetch', { request: { url: origin + path, mode, method } });
  return { run, get, stored, caches, self };
}

test('keeps every file on install and drops older versions', async () => {
  const sw = start();
  await sw.run('install');
  expect([...sw.stored]).toEqual(['/p/', '/p/index.html', '/p/assets/a.js']);
  await sw.run('activate');
  expect(sw.caches.delete).toHaveBeenCalledExactlyOnceWith('frostline-old');
  expect(sw.self.clients.claim).toHaveBeenCalled();
});

test('serves files from the cache and pages from the network first', async () => {
  const sw = start();
  await sw.run('install');
  expect(await sw.get('/p/assets/a.js')).toBe('cached /p/assets/a.js');
  expect(await sw.get('/p/other.json')).toBe('from the network');
  expect(await sw.get('/p/demo', 'navigate')).toBe('from the network');
});

test('opens any page from the cache with no network', async () => {
  const sw = start(true);
  await sw.run('install');
  expect(await sw.get('/p/demo', 'navigate')).toBe('cached /p/index.html');
});

test('leaves other sites, non-GET requests and the API alone', async () => {
  const sw = start();
  expect(await sw.get('/api/stats')).toBeUndefined();
  expect(await sw.get('/x', 'cors', 'POST')).toBeUndefined();
  expect(await sw.get('/x', 'cors', 'GET', 'https://other.example')).toBeUndefined();
});

test('the recording and the per-page copies are not downloaded ahead of time', () => {
  const ahead = (file: string) => !LEFT_OUT.test(file);
  expect(['media/crash.mp4', 'try.html', 'lab.html'].filter(ahead)).toEqual([]);
  expect(['index.html', 'media/crash.jpg', 'theme.js'].filter(ahead)).toHaveLength(3);
});
