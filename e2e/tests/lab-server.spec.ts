// The Lab page against a running server edition: scripts/server-smoke.sh runs this.
import { expect, test } from './support';

test('start traffic, crash the engine and watch it come back with its hash intact', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('lab');
  await page.getByRole('button', { name: 'Start traffic' }).click();
  const saved = page.getByText('Payments saved').locator('xpath=following-sibling::p[1]');
  await expect
    .poll(async () => Number((await saved.innerText()).replaceAll(',', '')), { timeout: 30_000 })
    .toBeGreaterThan(30_000);
  // Killed in the middle of the traffic, as a real crash would be.
  await page.getByRole('button', { name: 'Crash the engine' }).click();
  await expect(page.getByText(/^Killed at [\d,]+ payments$/)).toBeVisible();
  await expect(page.getByText('That count is up to half a second old, so the engine can come back with more.')).toBeVisible();
  await expect(page.getByText(/^Back in \d+\.\d s\. [\d,]+ payments\. Hash matches\.$/)).toBeVisible({ timeout: 60_000 });
  // Traffic started again adds new payments; it does not repeat the ones already saved.
  const after = Number((await saved.innerText()).replaceAll(',', ''));
  await page.getByRole('button', { name: 'Start traffic' }).click();
  await expect
    .poll(async () => Number((await saved.innerText()).replaceAll(',', '')), { timeout: 15_000 })
    .toBeGreaterThan(after + 5_000);
  await page.getByRole('button', { name: 'Stop traffic' }).click();
  await expect(page.getByText('A second').locator('xpath=following-sibling::p[1]')).toHaveText('0', { timeout: 15_000 });
});
