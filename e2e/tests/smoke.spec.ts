// Every page answers and the demo reaches step 6. Also run against the published site by scripts/smoke.sh.
import { atStep, expect, PAGES, settled, test } from './support';

for (const path of PAGES) {
  test(`/${path} answers`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);
    await settled(page, path);
  });
}

test('the checker reads its sample and says what to release', async ({ page }) => {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByTestId('printed-letter')).toContainText('remaining ₹11,550 be released');
});

test('the engine loads and the demo runs to step 6 with the right amounts', async ({ page }) => {
  await page.goto('demo');
  await atStep(page, 1);
  for (let step = 2; step <= 6; step++) {
    await page.getByRole('button', { name: step === 5 ? 'Report the fraud' : 'Next step' }).click();
    await atStep(page, step);
  }
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Hold only the stolen₹30,000');
});
