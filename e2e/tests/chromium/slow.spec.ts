// A slow processor. Only Chromium can be told to slow down.
import { atStep, test } from '../support';

test('the demo still reaches step 6 on a processor six times slower', async ({ page }) => {
  test.setTimeout(120_000);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('demo');
  await atStep(page, 1);
  for (let step = 2; step <= 6; step++) await page.keyboard.press('ArrowRight');
  await atStep(page, 6);
});
