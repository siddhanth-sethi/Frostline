import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts only reads the environment and starts listening; the Docker smoke test runs it.
      exclude: ['src/main.ts'],
      reporter: ['text-summary'],
      thresholds: { lines: 85 },
    },
  },
});
