// Light, Dark and System: no flash on load, the choice is kept, and it works from the keyboard.
import { atStep, expect, settled, test } from './support';

const html = 'html';

test.describe('with the system set to light', () => {
  test.use({ colorScheme: 'light' });

  test('a saved dark theme is in place before the page has a body', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('frostline-theme', 'dark');
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        observer.disconnect();
        document.documentElement.dataset.atFirstBody = document.documentElement.dataset.theme ?? 'none';
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('./');
    await expect(page.locator(html)).toHaveAttribute('data-at-first-body', 'dark');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 17, 16)');
    // A plain blocking script in the head, which the security policy allows.
    const script = page.locator('head > script[src$="theme.js"]');
    await expect(script).toHaveCount(1);
    expect(await script.evaluate((s: HTMLScriptElement) => [s.async, s.defer, s.type])).toEqual([false, false, '']);
  });

  test('a choice is kept under one key, and System follows the system', async ({ page }) => {
    await page.goto('./');
    await settled(page, ''); // a reload must not cut the engine off half way through loading
    const group = page.getByRole('group', { name: 'Theme' });
    await expect(group.getByRole('radio', { name: 'System' })).toBeChecked();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);

    await group.getByRole('radio', { name: 'Dark' }).check();
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
    await expect(group.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['frostline-theme']);

    await group.getByRole('radio', { name: 'System' }).check();
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
    await expect(group.getByRole('radio', { name: 'System' })).toBeChecked();
  });

  test('a change in one tab shows in another', async ({ page, context }) => {
    await page.goto('./');
    const other = await context.newPage();
    await other.goto('proof');
    await other.getByRole('radio', { name: 'Dark' }).check();
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  test('arrow keys move through the themes, and do not step the demo', async ({ page }) => {
    await page.goto('demo?step=3');
    await atStep(page, 3);
    await page.getByRole('radio', { name: 'System' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeFocused();
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Dark' })).toHaveCSS('outline-style', 'solid');
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'light');
    await atStep(page, 3);
  });

  test('still changes where storage is blocked', async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new Error('blocked');
      };
      Storage.prototype.getItem = blocked;
      Storage.prototype.setItem = blocked;
    });
    await page.goto('./');
    await page.getByRole('radio', { name: 'Dark' }).check();
    await expect(page.locator(html)).toHaveAttribute('data-theme', 'dark');
  });
});
