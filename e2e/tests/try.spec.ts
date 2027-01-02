// The Try it page in real browsers: changed payments, random checks, both themes, both widths
// and the keyboard. The shared fixture also fails any of these if a request leaves the site.
import type { Page } from '@playwright/test';
import { expect, settled, test } from './support';

const group = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const field = (page: Page, row: string, label: string) => group(page, row).getByLabel(label, { exact: true });
const totals = (page: Page) => page.getByRole('region', { name: 'Totals' });
const run = (page: Page) => page.getByRole('button', { name: 'Run 1,000 random checks' });

async function open(page: Page) {
  await page.goto('try');
  await settled(page, 'try');
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test.describe(`${theme} at ${width}px`, () => {
      test.use({ colorScheme: theme, viewport: { width, height: 900 } });

      test('changed payments are worked out again by the engine', async ({ page }) => {
        await open(page);
        await expect(page.getByTestId('measured')).toHaveText(
          /^Calculated by the C\+\+ engine in your browser in [\d,]+ microseconds\.$/,
        );
        await expect(totals(page)).toContainText('Hold only the stolen₹900');

        // The shop pays on only 5,000, so 13,900 stays; oldest first, the 900 is still there.
        await field(page, 'Payment 2', 'Amount (₹)').fill('5,000');
        await page.getByRole('radio', { name: 'Oldest money leaves first' }).check();
        await expect(totals(page)).toContainText('Freeze every account₹13,900');

        await page.getByRole('button', { name: 'Add a payment' }).click();
        await field(page, 'Payment 3', 'From').fill("Ravi's shop");
        await field(page, 'Payment 3', 'To').fill('Cash');
        await field(page, 'Payment 3', 'Amount (₹)').fill('13,900');
        await expect(totals(page)).toContainText('Withdrawn₹900');
        await page.getByRole('button', { name: 'Remove payment 3' }).click();
        await expect(totals(page)).toContainText('Withdrawn₹0');

        await field(page, 'Payment 1', 'Amount (₹)').fill('901');
        await expect(group(page, 'Payment 1').getByRole('alert')).toHaveText(
          'Buyer has ₹900 at 10:00, not enough to pay ₹901.',
        );
        await expect(page.getByTestId('measured')).toHaveCount(0);
        await page.getByRole('button', { name: 'Reset' }).click();
        await expect(totals(page)).toContainText('Hold only the stolen₹900');
        await expect(field(page, 'Payment 2', 'Amount (₹)')).toHaveValue('10,000');
      });

      test('1,000 random checks all match, off the page thread', async ({ page }) => {
        await open(page);
        const workers: string[] = [];
        page.on('worker', (w) => workers.push(w.url()));
        await run(page).click();
        await expect(page.getByTestId('checks-count')).toHaveText('1,000 of 1,000 matched', { timeout: 30_000 });
        await expect(page.getByText('Seed 2027. Finished.')).toBeVisible();
        await expect(page.getByTestId('mismatch')).toHaveCount(0);
        expect(workers).toHaveLength(1);
        // Another seed, another thousand.
        await page.getByLabel('Seed').fill('5');
        await run(page).click();
        await expect(page.getByText('Seed 5. Finished.')).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId('checks-count')).toHaveText('1,000 of 1,000 matched');
      });

      test('a random example shows its seed and fits the screen', async ({ page }) => {
        await open(page);
        for (let i = 0; i < 3; i++) {
          await page.getByRole('button', { name: 'Surprise me' }).click();
          await expect(page.getByText(/^Random example, seed \d+\.$/)).toBeVisible();
          await expect(page.getByTestId('measured')).toBeVisible();
          await expect(page.getByRole('heading', { name: 'Fix these first' })).toHaveCount(0);
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(wide).toBeLessThanOrEqual(0);
        }
      });
    });
  }
}

test('can be used from the keyboard alone', async ({ page }) => {
  await open(page);
  await field(page, 'Payment 2', 'Amount (₹)').focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12,000');
  await expect(totals(page)).toContainText('Freeze every account₹18,900');
  await expect(page.getByRole('table', { name: 'Accounts the money reached' })).toContainText('Wholesaler2₹12,000');

  await group(page, 'Payment 1').getByRole('checkbox', { name: 'Stolen' }).focus();
  await page.keyboard.press(' ');
  await expect(page.getByText('Mark at least one payment as stolen')).toBeVisible();
  await page.keyboard.press(' ');

  await page.getByRole('radio', { name: "Victims' money leaves first" }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Oldest money leaves first' })).toBeChecked();
  await expect(totals(page)).toContainText('Hold only the stolen₹900');

  await page.getByRole('button', { name: 'Add a payment' }).focus();
  await page.keyboard.press('Enter');
  await expect(field(page, 'Payment 3', 'From')).toBeFocused();
  await page.getByRole('button', { name: 'Remove payment 3' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Add a payment' })).toBeFocused();

  await page.getByRole('button', { name: 'Surprise me' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^Random example, seed \d+\.$/)).toBeVisible();
  await run(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('checks-count')).toHaveText('1,000 of 1,000 matched', { timeout: 30_000 });
});

test('nothing typed is saved or sent', async ({ page }) => {
  await open(page);
  const sent: string[] = [];
  page.context().on('request', (r) => {
    if (r.method() !== 'GET' || r.postData() !== null || r.url().includes('Private')) sent.push(r.url());
  });
  await field(page, 'Payment 1', 'From').fill('Private');
  await field(page, 'Opening balance 2', 'Account').fill('Private');
  await expect(totals(page)).toContainText('Hold only the stolen₹900');
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie, location.search])).toEqual([
    0,
    0,
    '',
    '',
  ]);
});
