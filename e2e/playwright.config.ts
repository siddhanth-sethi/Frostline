import { defineConfig, devices } from '@playwright/test';

// Set SITE_URL to test a site that is already running, such as the published one.
const external = process.env.SITE_URL;
// `make visual` runs the browser in the Playwright Linux image, so screenshots are the same
// everywhere, while the site is served from this machine.
const remoteBrowser = process.env.VISUAL_BROWSER;

export default defineConfig({
  testDir: './tests',
  testIgnore: remoteBrowser ? [] : ['**/visual.spec.ts'],
  snapshotPathTemplate: '{testDir}/screenshots/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0, // a test that passes only on a second try is a bug
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: external ?? 'http://localhost:4173/frostline/',
    viewport: { width: 1440, height: 900 },
    ...(remoteBrowser && { connectOptions: { wsEndpoint: remoteBrowser, exposeNetwork: '<loopback>' } }),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    // Tests in tests/chromium use things only Chromium offers.
    { name: 'firefox', testIgnore: '**/chromium/**', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } },
    { name: 'webkit', testIgnore: '**/chromium/**', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: external
    ? undefined
    : {
        command: 'npm run build -w web && npm run preview -w web',
        cwd: '..',
        url: 'http://localhost:4173/frostline/',
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
