// TESTING T20. Also run against the published site by scripts/smoke.sh.
import { atStep, expect, PAGES, settled, test } from './support';

for (const path of PAGES) {
  test(`/${path} answers`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    await settled(page, path);
  });
}

test('the engine loads and the demo runs to step 6 with the right amounts', async ({ page }) => {
  await page.goto('demo');
  await atStep(page, 1);
  for (let step = 2; step <= 6; step++) {
    await page.getByRole('button', { name: step === 5 ? 'Report the fraud' : 'Next step' }).click();
    await atStep(page, step);
  }
  await expect(page.getByRole('complementary', { name: 'Totals' })).toContainText('Hold only the stolen₹30,000');
});
