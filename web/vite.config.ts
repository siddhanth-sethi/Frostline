/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { offline } from './sw-plugin.ts';

// The one content security policy for the site: nothing from anywhere else.
export const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; " +
  "object-src 'none'; base-uri 'none'";

const ROUTES = ['demo', 'try', 'proof', 'check', 'lab'];

// The faces the first screen needs; the latin-ext files hold the rupee sign.
const FIRST_FONTS = /(inter|space-grotesk)-latin(-ext)?-wght-normal.*\.woff2$/;

// Added only to the built site: the dev server needs inline scripts to reload pages.
function sitePolicy(): Plugin {
  let base = '/';
  return {
    name: 'site-policy',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_, { bundle }) => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
        // Asked for early, so that text does not change shape after it is first drawn.
        ...Object.keys(bundle ?? {})
          .filter((file) => FIRST_FONTS.test(file))
          .map((file) => ({
            tag: 'link',
            attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: base + file },
            injectTo: 'head' as const,
          })),
      ],
    },
    // GitHub Pages serves 404.html for any path it has no file for, which makes deep links work.
    // Each real page also gets its own file, so opening it directly answers 200, not 404.
    closeBundle() {
      const dist = resolve(import.meta.dirname, 'dist');
      for (const name of ['404', ...ROUTES]) copyFileSync(resolve(dist, 'index.html'), resolve(dist, `${name}.html`));
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the site under /Frostline/. The server edition sets VITE_BASE=/.
  base: process.env.VITE_BASE ?? (command === 'build' || isPreview ? '/Frostline/' : '/'),
  plugins: [react(), tailwindcss(), sitePolicy(), offline()],
  // Asking for a file that isn't there would log an error, so the page is told at build time.
  define: {
    __HAS_BENCHMARKS__: JSON.stringify(existsSync(resolve(import.meta.dirname, 'public/benchmarks.json'))),
    __HAS_VIDEO__: JSON.stringify(existsSync(resolve(import.meta.dirname, 'public/media/crash.mp4'))),
    // Only the server edition's build, and local development, have an API to talk to.
    __HAS_API__: JSON.stringify(process.env.VITE_API === '1' || (command === 'serve' && !isPreview)),
  },
  worker: { format: 'es' },
  // The sample statement lives with the other fixtures, one level up.
  server: { fs: { allow: ['..'] }, proxy: { '/api': 'http://127.0.0.1:8787' } },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'sw-plugin.ts'],
      // The wasm glue is generated; main and worker are the two lines that start things,
      // which the browser tests cover. The styleguide exists only in development.
      exclude: ['src/wasm/**', 'src/main.tsx', 'src/engine/worker.ts', 'src/pages/Styleguide.tsx', 'src/**/*.d.ts', 'src/engine/types.ts'],
      reporter: ['text-summary', 'text'],
      // Limits that fail the build.
      thresholds: {
        'src/lib/**': { lines: 95 },
        'src/trail/layout.ts': { lines: 95 },
        'src/checker/parse/**': { lines: 95 },
        'src/**': { lines: 85 },
      },
    },
  },
}));
