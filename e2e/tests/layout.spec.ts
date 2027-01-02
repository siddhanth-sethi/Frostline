// Every page from a small phone to a desktop, zoomed, and with the text twice the size:
// nothing spills sideways.
import type { Page } from '@playwright/test';
import { atStep, expect, PAGES, settled, test } from './support';

const SIZES = [
  { name: '320px wide', viewport: { width: 320, height: 720 } },
  { name: '390px wide', viewport: { width: 390, height: 844 } },
  { name: '768px wide', viewport: { width: 768, height: 1024 } },
  { name: '1024px wide', viewport: { width: 1024, height: 768 } },
  { name: '1280px wide', viewport: { width: 1280, height: 800 } },
  { name: '1440px wide', viewport: { width: 1440, height: 900 } },
  // At 200% zoom a 1440 by 900 window has half as many CSS pixels.
  { name: '200% zoom', viewport: { width: 720, height: 450 } },
];

const spill = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function showResult(page: Page) {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport });
    for (const path of [...PAGES, 'demo?step=6', 'demo?step=8']) {
      test(`/${path} does not scroll sideways`, async ({ page }) => {
        await page.goto(path);
        await settled(page, path);
        expect(await spill(page)).toBeLessThanOrEqual(0);
      });
    }
    test('the checker result does not scroll sideways', async ({ page }) => {
      await showResult(page);
      expect(await spill(page)).toBeLessThanOrEqual(0);
    });
  });
}

/** Text twice the size, as a person who needs it would set it. */
const enlarge = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% }' });

/** Boxes that hide what does not fit must have room for all of it. */
const clipped = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.trail-node, .btn, .block-legend li, .strip > *')]
      .filter((el) => el.scrollHeight > el.clientHeight + 1 || (!el.matches('.trail-node') && el.scrollWidth > el.clientWidth + 1))
      .map((el) => `${el.className}: ${el.textContent}`),
  );

for (const width of [320, 390, 1280, 1440]) {
  test.describe(`200% text at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const path of [...PAGES, 'demo?step=6']) {
      test(`/${path} wraps and stays whole`, async ({ page }) => {
        await page.goto(path);
        await settled(page, path);
        if (path.includes('step=')) await atStep(page, 6);
        await enlarge(page);
        await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);
        expect(await clipped(page)).toEqual([]);
      });
    }
    test('the checker result wraps and stays whole', async ({ page }) => {
      await showResult(page);
      await enlarge(page);
      await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);
      expect(await clipped(page)).toEqual([]);
    });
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
  // The counts always start on the line under the label, however long they are.
  const label = (await counters.getByText('Simulated UPI traffic').boundingBox())!;
  const payments = (await page.getByTestId('payments').boundingBox())!;
  expect(payments.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
});

test('on a phone the trail is a list by layer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('demo?step=6');
  await expect(page.getByRole('list', { name: 'Trail, by layer' })).toContainText('Wholesaler layer 3Hold ₹900');
});

test('the side panel sits beside the trail from 1200px and under it below that', async ({ page }) => {
  const panel = page.getByRole('complementary', { name: 'Rule and accounts' });
  const trail = page.getByRole('region', { name: 'Money trail' });
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('demo?step=6');
  await atStep(page, 6);
  expect((await panel.boundingBox())!.width).toBe(380);
  expect((await panel.boundingBox())!.x).toBeGreaterThan((await trail.boundingBox())!.x + (await trail.boundingBox())!.width);
  await page.setViewportSize({ width: 1199, height: 800 });
  await expect.poll(async () => (await panel.boundingBox())!.y).toBeGreaterThan((await trail.boundingBox())!.y);
  expect((await panel.boundingBox())!.x).toBe((await trail.boundingBox())!.x);
});

test('at 1440px the story trail fits without scrolling', async ({ page }) => {
  await page.goto('demo?step=6');
  await atStep(page, 6);
  await expect.poll(() => page.locator('.trail-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

// The heading is two lines of its own, and they start where the text under them starts.
for (const width of [390, 768, 900, 1440]) {
  test(`the home heading lines up with its text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./');
    const edge = async (selector: string) => (await page.locator(selector).first().boundingBox())!.x;
    const text = await edge('.home-top p');
    expect(await edge('.home-top h1 > span')).toBeCloseTo(text, 0);
    expect(await edge('.home-top h1 > span:nth-child(2)')).toBeCloseTo(text, 0);
  });
}
