// axe finds nothing serious in either theme, captions are announced, the keyboard reaches
// everything, motion can be turned off.
import AxeBuilder from '@axe-core/playwright';
import { atStep, expect, PAGES, settled, stepCaption, test } from './support';

async function serious(page: import('@playwright/test').Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } });

    for (const path of [...PAGES, ...[2, 3, 4, 5, 6, 7, 8].map((n) => `demo?step=${n}`)]) {
      test(`/${path} has no serious accessibility problem`, async ({ page }) => {
        await page.goto(path);
        await settled(page, path);
        if (path.includes('step=')) await atStep(page, Number(path.split('=')[1]));
        expect(await serious(page)).toEqual([]);
      });
    }

    test('a chosen rule on the home page is accessible', async ({ page }) => {
      await page.goto('./');
      await settled(page, '');
      await page.getByRole('button', { name: 'Oldest money leaves first' }).click();
      expect(await serious(page)).toEqual([]);
    });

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

    test('the checker result, and its error summary, are accessible', async ({ page }) => {
      await page.goto('check');
      await page.getByRole('button', { name: 'Try it with a sample' }).click();
      await page.getByRole('checkbox', { name: /700000000003/ }).check();
      await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
      expect(await serious(page)).toEqual([]);
      await page.getByLabel(/Last 4 digits/).fill('12');
      await expect(page.getByRole('heading', { name: 'Fix these first' })).toBeVisible();
      expect(await serious(page)).toEqual([]);
    });
  });
}

test('the block on the home page works from the keyboard', async ({ page, browserName }) => {
  await page.goto('./');
  await settled(page, '');
  const slider = page.getByRole('slider', { name: 'Pull out the stolen money' });
  await slider.focus();
  await expect(slider).toHaveValue('42');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('43');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('100');
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  // Safari's Tab key passes over buttons; Option with Tab reaches everything.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(slider).toHaveValue('42');
  await expect(page.getByRole('button', { name: 'Reset' })).toBeFocused();
});

test('the checker can be used, and its errors reached, from the keyboard alone', async ({ page }) => {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: /700000000003/ }).focus();
  await page.keyboard.press(' ');
  await page.getByLabel(/Last 4 digits/).focus();
  await page.keyboard.type('12');
  await page.getByRole('link', { name: /^Last 4 digits: enter/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(/Last 4 digits/)).toBeFocused();
  await page.keyboard.type('34');
  await page.getByRole('link', { name: 'Edit complaint number' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(/Complaint number/)).toBeFocused();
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

test('with reduced motion the block neither arrives nor glides', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await settled(page, '');
  await expect(page.locator('.block-art .assembly')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.block-art .slab').first()).toHaveCSS('transition-duration', '0s');
});
