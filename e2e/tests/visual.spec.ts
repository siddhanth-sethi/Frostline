// TESTING T16: screenshots of six states at both widths. A difference over 0.5% fails.
// Run with `make visual`; after a deliberate change, `make visual-update`.
import { atStep, expect, settled, test } from './support';

const STATES = [
  { name: 'home', path: '' },
  { name: 'demo-before-report', path: 'demo?step=3' },
  { name: 'demo-what-to-hold', path: 'demo?step=6' },
  { name: 'demo-ring', path: 'demo?step=8' },
  { name: 'proof', path: 'proof' },
  { name: 'check', path: 'check' },
];

for (const width of [1440, 390]) {
  for (const state of STATES) {
    test(`${state.name} at ${width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(state.path);
      await settled(page, state.path);
      if (state.path.includes('step=')) await atStep(page, Number(state.path.split('=')[1]));
      await expect(page).toHaveScreenshot(`${state.name}-${width}.png`, {
        fullPage: true,
        maxDiffPixelRatio: 0.005,
        // These change from run to run: the running counters and the measured trace time.
        mask: [page.locator('header .counters'), page.locator('.benchmarks'), ...(state.path === 'demo?step=8' ? [page.locator('.stepbar [aria-live]')] : [])],
        maskColor: '#d9d9d9',
      });
    });
  }
}
