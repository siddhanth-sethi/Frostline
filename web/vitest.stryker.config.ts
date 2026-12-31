// Only the tests of the parser and of src/lib, for mutation testing (`make mutate-web`).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['test/checker/parse.test.ts', 'test/checker/text.test.ts', 'test/money.test.ts', 'test/names.test.ts', 'test/media.test.tsx'],
    setupFiles: ['test/setup.ts'],
    testTimeout: 60_000,
  },
});
