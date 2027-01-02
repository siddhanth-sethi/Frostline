// Screenshots of eight states at both widths, in both themes. A difference over 0.5% fails.
// Run with `make visual`; after a deliberate change, `make visual-update`.
import { atStep, expect, settled, test } from './support';

const STATES = [
  { name: 'home', path: '' },
  { name: 'demo-before-report', path: 'demo?step=3' },
  { name: 'demo-what-to-hold', path: 'demo?step=6' },
  { name: 'demo-ring', path: 'demo?step=8' },
  { name: 'try', path: 'try' },
  { name: 'lab', path: 'lab' },
  { name: 'proof', path: 'proof' },
  { name: 'check', path: 'check' },
];

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1440, 390]) {
    for (const state of STATES) {
      const file = `${state.name}-${width}${theme === 'dark' ? '-dark' : ''}.png`;
      test(`${state.name} at ${width}px, ${theme}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
        await page.setViewportSize({ width, height: 900 });
        await page.goto(state.path);
        await settled(page, state.path);
        if (state.path.includes('step=')) await atStep(page, Number(state.path.split('=')[1]));
        await expect(page).toHaveScreenshot(file, {
          fullPage: true,
          maxDiffPixelRatio: 0.005,
          // These change from run to run: the running counters, the measured trace times and
          // the video player's own spinner (recording.spec looks at the player).
          mask: [page.locator('header .counters'), page.locator('.benchmarks'), page.getByTestId('measured'), page.locator('video'), ...(state.path === 'demo?step=8' ? [page.locator('.stepbar [aria-live]')] : [])],
          maskColor: theme === 'dark' ? '#41413f' : '#cbcbc5',
        });
      });
    }
  }
}
