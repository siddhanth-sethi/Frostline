// TESTING T17: axe finds nothing serious, captions are announced, motion can be turned off.
import AxeBuilder from '@axe-core/playwright';
import { atStep, expect, PAGES, settled, stepCaption, test } from './support';

async function serious(page: import('@playwright/test').Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const path of [...PAGES, ...[2, 3, 4, 5, 6, 7, 8].map((n) => `demo?step=${n}`)]) {
  test(`/${path} has no serious accessibility problem`, async ({ page }) => {
    await page.goto(path);
    await settled(page, path);
    if (path.includes('step=')) await atStep(page, Number(path.split('=')[1]));
    expect(await serious(page)).toEqual([]);
  });
}

test('the table view and presenter view are accessible too', async ({ page }) => {
  await page.goto('demo?step=6');
  await atStep(page, 6);
  await page.getByRole('button', { name: 'View as table' }).click();
  await page.keyboard.press('Tab'); // leave the button so letter keys reach the page
  await page.keyboard.press('p');
  await page.keyboard.press('n');
  await expect(page.getByRole('table', { name: 'Accounts the money reached' })).toBeVisible();
  expect(await serious(page)).toEqual([]);
});

test('the checker result is accessible', async ({ page }) => {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
  expect(await serious(page)).toEqual([]);
});

test('step captions are announced', async ({ page }) => {
  await page.goto('demo?step=4');
  await expect(stepCaption(page)).toHaveAttribute('aria-live', 'polite');
});

test('with reduced motion the end state shows at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('demo?step=4');
  await atStep(page, 4);
  await page.getByRole('button', { name: 'Report the fraud' }).click();
  await atStep(page, 5);
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll('.draw-in, .markbar-grow')].filter(
      (el) => getComputedStyle(el).animationName !== 'none' || getComputedStyle(el).opacity !== '1',
    ).length,
  );
  expect(await page.locator('.draw-in').count()).toBeGreaterThan(0);
  expect(moving).toBe(0);
});
