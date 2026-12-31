// TESTING T15: the whole journey, in every browser.
import { atStep, expect, stepCaption, test } from './support';

test('the full demo by mouse, with every caption', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('link', { name: 'Run the demo' }).click();
  await atStep(page, 1);
  for (let step = 2; step <= 8; step++) {
    await page.getByRole('button', { name: step === 5 ? 'Report the fraud' : 'Next step' }).click();
    await atStep(page, step);
  }
  await expect(page.getByRole('button', { name: 'Next step' })).toBeDisabled();
});

test('the full demo by keyboard only', async ({ page }) => {
  await page.goto('demo');
  await atStep(page, 1);
  for (let step = 2; step <= 8; step++) {
    await page.keyboard.press(step % 2 ? 'ArrowRight' : ' ');
    await atStep(page, step);
  }
  await page.keyboard.press('ArrowLeft');
  await atStep(page, 7);
  await page.keyboard.press('r');
  await atStep(page, 1);
});

test('the amounts on screen at step 6 match the hand-worked ones', async ({ page }) => {
  await page.goto('demo?step=6');
  await atStep(page, 6);
  const totals = page.getByRole('complementary', { name: 'Totals' });
  await expect(totals).toContainText('Freeze every account₹1,73,000');
  await expect(totals).toContainText('Hold only the stolen₹30,000');
  await expect(totals).toContainText('Withdrawn₹20,000');
  await expect(page.getByRole('group', { name: "Ravi's shop, nothing to hold" })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Wholesaler, hold ₹900 of ₹1,30,000' })).toBeVisible();
});

test('refresh, back, forward and restart all land where expected', async ({ page }) => {
  await page.goto('demo');
  await atStep(page, 1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await atStep(page, 3);
  await page.reload();
  await atStep(page, 3);
  await page.getByRole('button', { name: 'Next step' }).click();
  await atStep(page, 4);
  await page.goBack();
  await atStep(page, 3);
  await page.goForward();
  await atStep(page, 4);
  await page.getByRole('button', { name: 'Restart' }).click();
  await atStep(page, 1);
});

test('the slider asks the same ledger about an earlier time', async ({ page }) => {
  await page.goto('demo?step=6');
  await atStep(page, 6);
  await page.getByRole('slider').fill('5');
  await expect(stepCaption(page)).toContainText('Holding only the stolen money locks ₹50,000');
});

test('works offline after the first load', async ({ page, context }) => {
  await page.goto('demo');
  await atStep(page, 1);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
    }
  });
  await context.setOffline(true);
  await page.reload();
  await atStep(page, 1);
  for (let step = 2; step <= 6; step++) await page.keyboard.press('ArrowRight');
  await atStep(page, 6);
  await context.setOffline(false);
});
