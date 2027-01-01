// Amounts must line up, and the rupee sign must come from the same font.
import { expect, test } from '@playwright/test';

async function widths(page: import('@playwright/test').Page, samples: [string, string][]) {
  return page.evaluate(async (list) => {
    await document.fonts.load('400 40px "IBM Plex Sans"', '₹0123456789');
    await document.fonts.ready;
    return list.map(([text, family]) => {
      const span = document.createElement('span');
      span.className = 'amount';
      span.textContent = text;
      span.style.fontSize = '40px';
      if (family) span.style.fontFamily = family;
      document.body.append(span);
      return span.getBoundingClientRect().width;
    });
  }, samples);
}

test('every digit has the same width', async ({ page }) => {
  await page.goto('./');
  const [ones, eights, zeros] = await widths(page, [['1111111', ''], ['8888888', ''], ['0000000', '']]);
  expect(eights).toBeCloseTo(ones, 1);
  expect(zeros).toBeCloseTo(ones, 1);
});

// If the glyph came from a fallback font, changing the fallback would change its width.
test('the rupee sign is drawn by IBM Plex Sans', async ({ page }) => {
  await page.goto('./');
  const [mono, serif, monoAlone] = await widths(page, [
    ['₹', '"IBM Plex Sans", monospace'],
    ['₹', '"IBM Plex Sans", serif'],
    ['₹', 'monospace'],
  ]);
  expect(mono).toBeCloseTo(serif, 2);
  expect(mono).not.toBeCloseTo(monoAlone, 2);
});

// A width in ch shrinks while the body font is still on its way, and a line that only just fits
// then wraps and pushes the whole page down.
test.describe('while the body font is still loading', () => {
  test.use({ serviceWorkers: 'block' }); // so the font request can be held back

  test('the opening keeps its width', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/ibm-plex-sans-latin-400*.woff2', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('./', { waitUntil: 'commit' });
    const line = page.locator('.home-top p').first();
    await line.waitFor();
    await page.waitForFunction(() => [...document.fonts].some((f) => f.weight === '600' && f.status === 'loaded'));
    const before = (await line.boundingBox())!.width;
    release();
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    expect((await line.boundingBox())!.width).toBe(before);
  });
});
