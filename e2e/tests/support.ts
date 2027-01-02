// Shared by the browser tests. Importing `test` from here makes every test fail on a console
// error or on any request that leaves the site.
import { expect, test as base, type Page } from '@playwright/test';

export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ context, baseURL }, use) => {
      const problems: string[] = [];
      const origin = new URL(baseURL!).origin;
      context.on('console', (m) => {
        if (m.type() === 'error') problems.push(`console: ${m.text()}`);
      });
      context.on('weberror', (e) => problems.push(`page error: ${e.error()}`));
      context.on('request', (r) => {
        const url = r.url();
        if (!url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) {
          problems.push(`request to another site: ${url}`);
        }
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const caption = (page: Page) => page.locator('[aria-live="polite"]').filter({ hasNot: page.locator('svg') }).last();
export const stepCaption = (page: Page) => page.locator('.stepbar [aria-live="polite"]');

/** What each step must say. The amounts are the ones worked out by hand for the story. */
export const CAPTIONS: (string | RegExp)[] = [
  '20,000 made-up accounts are paying each other.',
  'A caller tricks Asha into sending ₹50,000 to Mule 1.',
  "₹30,000 goes to Mule 2. ₹900 is spent at Ravi's shop. Ravi pays his wholesaler ₹10,000. He has no idea.",
  'Mule 2 withdraws ₹20,000.',
  /^The trail took [\d,]+ microseconds to find\.$/,
  "Freezing every account would lock ₹1,73,000. Holding only the stolen money locks ₹30,000, and Ravi's shop keeps running.",
  'Within 14 minutes, all ₹50,000 could still be held.',
  /^35 accounts, 3 reported payments, traced in [\d,]+ microseconds\.$/,
];

export const atStep = async (page: Page, step: number) => {
  await expect(page.getByText(`Step ${step} of 8`)).toBeVisible();
  await expect(stepCaption(page)).toHaveText(CAPTIONS[step - 1]);
};

export const PAGES = ['', 'demo', 'try', 'proof', 'check', 'lab'];

/** Waits until a page has finished working things out. */
export async function settled(page: Page, path: string) {
  if (path === '') {
    await expect(page.getByRole('table', { name: /Official example 1/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /A block standing for ₹1,73,000/ })).toBeVisible();
  }
  if (path === 'try') await expect(page.getByTestId('measured')).toBeVisible();
  if (path === 'proof') await expect(page.getByRole('heading', { name: 'The rule matters' })).toBeVisible();
  if (path.startsWith('demo')) await expect(page.getByTestId('payments')).toContainText('payments');
  await page.evaluate(() => document.fonts.ready);
}
