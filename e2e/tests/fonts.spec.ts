// Amounts must line up, and the rupee sign must come from the same font as the digits.
import { expect, test } from '@playwright/test';

const FACES = ['Inter Variable', 'Space Grotesk Variable'];

async function widths(page: import('@playwright/test').Page, samples: [string, string][]) {
  return page.evaluate(async ({ list, faces }) => {
    for (const face of faces) await document.fonts.load(`650 40px "${face}"`, '₹0123456789');
    await document.fonts.ready;
    return list.map(([text, family]) => {
      const span = document.createElement('span');
      span.className = 'amount';
      span.textContent = text;
      span.style.fontSize = '40px';
      span.style.fontWeight = '650';
      span.style.fontFamily = family;
      document.body.append(span);
      return span.getBoundingClientRect().width;
    });
  }, { list: samples, faces: FACES });
}

for (const face of FACES) {
  test(`every digit has the same width in ${face}`, async ({ page }) => {
    await page.goto('./');
    const digits = await widths(page, [...'0123456789'].map((d) => [d.repeat(7), `"${face}"`] as [string, string]));
    for (const width of digits) expect(width).toBeCloseTo(digits[0], 1);
  });

  // If the glyph came from a fallback font, changing the fallback would change its width.
  test(`the rupee sign is drawn by ${face}`, async ({ page }) => {
    await page.goto('./');
    const [mono, serif, monoAlone] = await widths(page, [
      ['₹', `"${face}", monospace`],
      ['₹', `"${face}", serif`],
      ['₹', 'monospace'],
    ]);
    expect(mono).toBeCloseTo(serif, 2);
    expect(mono).not.toBeCloseTo(monoAlone, 2);
  });
}

test('headings and large amounts use Space Grotesk, the rest Inter', async ({ page }) => {
  await page.goto('demo?step=6');
  const total = page.getByRole('region', { name: 'Totals' }).locator('.amount').first();
  await expect(total).toHaveText('₹1,73,000');
  await expect(total).toHaveCSS('font-family', /^"?Space Grotesk Variable"?,/);
  await expect(total).toHaveCSS('font-variant-numeric', 'tabular-nums');
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveCSS('font-family', /^"?Space Grotesk Variable"?,/);
  await expect(page.locator('body')).toHaveCSS('font-family', /^"?Inter Variable"?,/);
});

// A width in ch shrinks while the body font is still on its way, and a line that only just fits
// then wraps and pushes the whole page down.
test.describe('while the body font is still loading', () => {
  test.use({ serviceWorkers: 'block' }); // so the font request can be held back

  test('the opening keeps its width', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/inter-latin-wght*.woff2', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('./', { waitUntil: 'commit' });
    const line = page.locator('.home-top p').first();
    await line.waitFor();
    await page.waitForFunction(() => [...document.fonts].some((f) => f.family.includes('Space Grotesk') && f.status === 'loaded'));
    const before = (await line.boundingBox())!.width;
    release();
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    expect((await line.boundingBox())!.width).toBe(before);
  });
});
