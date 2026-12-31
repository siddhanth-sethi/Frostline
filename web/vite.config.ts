/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => ({
  // GitHub Pages serves the site under /frostline/. The server edition sets VITE_BASE=/.
  base: process.env.VITE_BASE ?? (command === 'build' || isPreview ? '/frostline/' : '/'),
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
  },
}));
