// Every page at phone and desktop widths, and at 200% zoom: nothing spills sideways.
import { expect, PAGES, settled, test } from './support';

const SIZES = [
  { name: '390px wide', viewport: { width: 390, height: 844 } },
  { name: '1440px wide', viewport: { width: 1440, height: 900 } },
  // At 200% zoom a 1440 by 900 window has half as many CSS pixels.
  { name: '200% zoom', viewport: { width: 720, height: 450 } },
];

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport });
    for (const path of [...PAGES, 'demo?step=8']) {
      test(`/${path} does not scroll sideways`, async ({ page }) => {
        await page.goto(path);
        await settled(page, path);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(wide).toBeLessThanOrEqual(0);
      });
    }
  });
}

// The counts change as the simulator runs; the page below them must not move.
test('on a phone the running counts have a line of their own', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('demo');
  await settled(page, 'demo');
  const counters = page.locator('header .counters');
  const width = async () => (await counters.boundingBox())!.width;
  const header = (await page.locator('header').boundingBox())!.width;
  expect(await width()).toBeGreaterThan(header - 40);
});

test('the checker result fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('on a phone the trail is a list by layer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('demo?step=6');
  await expect(page.getByRole('list', { name: 'Trail, by layer' })).toContainText('Wholesaler layer 3Hold ₹900');
});
