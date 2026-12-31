// Task 5.1: amounts must line up, and the rupee sign must come from the same font.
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
