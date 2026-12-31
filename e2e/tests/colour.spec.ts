// TESTING T16: only the palette appears, and blue only inside data-stolen="true".
import { atStep, expect, PAGES, settled, test } from './support';

async function strays(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const palette = new Set(['255,255,255', '0,0,0', '20,51,255', '232,236,255', '217,217,217', '89,89,89']);
    const blue = new Set(['20,51,255', '232,236,255']);
    const found: string[] = [];
    for (const el of document.querySelectorAll('body, body *')) {
      const s = getComputedStyle(el);
      if (s.display === 'none') continue;
      const used: [string, string][] = [['color', s.color], ['background-color', s.backgroundColor]];
      for (const side of ['top', 'right', 'bottom', 'left']) {
        if (parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0) {
          used.push([`border-${side}`, s.getPropertyValue(`border-${side}-color`)]);
        }
      }
      if (s.outlineStyle !== 'none') used.push(['outline', s.outlineColor]);
      if (el instanceof SVGElement) used.push(['fill', s.fill], ['stroke', s.stroke]);
      for (const [property, value] of used) {
        if (value === 'none') continue;
        const parts = value.match(/^rgba?\(([^)]+)\)$/)?.[1].split(/[,\s/]+/).filter(Boolean);
        const where = `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''} ${property} ${value}`;
        if (!parts) found.push(`not an rgb colour: ${where}`);
        else if (parts.length === 4 && Number(parts[3]) === 0) continue; // fully see-through
        else {
          const colour = parts.slice(0, 3).join(',');
          if (!palette.has(colour)) found.push(`outside the palette: ${where}`);
          else if (blue.has(colour) && !el.closest('[data-stolen="true"]')) found.push(`blue without stolen money: ${where}`);
        }
      }
    }
    return [...new Set(found)].slice(0, 20);
  });
}

for (const path of [...PAGES, 'demo?step=3', 'demo?step=6', 'demo?step=8']) {
  test(`/${path} uses only the palette, with blue for stolen money`, async ({ page }) => {
    await page.goto(path);
    await settled(page, path);
    if (path.includes('step=')) await atStep(page, Number(path.split('=')[1]));
    if (path === '') await page.getByRole('button', { name: 'Oldest money leaves first' }).click();
    expect(await strays(page)).toEqual([]);
  });
}

test('the checker result uses only the palette, with blue for disputed money', async ({ page }) => {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
  expect(await strays(page)).toEqual([]);
});

test('nothing is blue before the fraud is reported', async ({ page }) => {
  await page.goto('demo?step=4');
  await atStep(page, 4);
  await expect(page.locator('[data-stolen]')).toHaveCount(0);
});
