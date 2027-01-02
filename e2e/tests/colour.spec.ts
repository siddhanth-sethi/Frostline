// In both themes only the palette appears, orange only inside data-stolen="true", and red,
// amber and green only in messages.
import type { Page } from '@playwright/test';
import { atStep, expect, PAGES, settled, test } from './support';

// Written out here rather than read from the page, so that a changed colour is noticed.
const THEMES = {
  light: {
    plain: 'f3f3f0 fafaf8 eaeae6 e2e2de dcdcd6 151514 444441 585854 cbcbc5 747470 181817 343431 41413e 171716',
    orange: 'bf3900 ff520d ffe3d3',
    status: '166534 dcfce7 854d0e fef3c7 b91c1c fee2e2',
  },
  dark: {
    plain: '111110 191918 242423 292928 32322f 3b3b38 f3f3f0 d2d2cb a8a8a1 41413f 96968f f4f4ef e8e8e3 d2d2cd 121210',
    orange: 'ff8b54 ff6b29 4c2d1d',
    status: '86efac 103425 fde68a 3a2b12 fca5a5 451d25',
  },
};
type Theme = keyof typeof THEMES;

async function strays(page: Page, theme: Theme) {
  return page.evaluate(({ plain, orange, status }) => {
    const set = (list: string) => new Set(list.split(' ').map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')));
    const [palette, marks, states] = [set(`${plain} ${orange} ${status}`), set(orange), set(status)];
    const found: string[] = [];
    for (const el of document.querySelectorAll('html, body, body *')) {
      for (const pseudo of [null, '::before', '::after']) {
        const s = getComputedStyle(el, pseudo);
        if (s.display === 'none' || (pseudo && (s.content === 'none' || s.content === 'normal'))) continue;
        const used: [string, string][] = [['color', s.color], ['background-color', s.backgroundColor]];
        for (const side of ['top', 'right', 'bottom', 'left']) {
          if (parseFloat(s.getPropertyValue(`border-${side}-width`)) > 0) {
            used.push([`border-${side}`, s.getPropertyValue(`border-${side}-color`)]);
          }
        }
        if (s.outlineStyle !== 'none') used.push(['outline', s.outlineColor]);
        if (s.textDecorationLine !== 'none') used.push(['underline', s.textDecorationColor]);
        if (s.accentColor !== 'auto') used.push(['accent', s.accentColor]);
        for (const colour of s.boxShadow.match(/rgba?\([^)]+\)/g) ?? []) used.push(['box-shadow', colour]);
        if (el instanceof SVGElement) used.push(['fill', s.fill], ['stroke', s.stroke]);
        for (const [property, value] of used) {
          if (value === 'none') continue;
          const parts = value.match(/^rgba?\(([^)]+)\)$/)?.[1].split(/[,\s/]+/).filter(Boolean);
          const where = `${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}${pseudo ?? ''} ${property} ${value}`;
          if (!parts) {
            found.push(`not an rgb colour: ${where}`);
            continue;
          }
          if (parts.length === 4 && Number(parts[3]) === 0) continue; // fully see-through
          const colour = parts.slice(0, 3).join(',');
          // The one soft shadow, under the block on the home page.
          if (colour === '0,0,0' && parts.length === 4 && el.matches('.art-shadow') && property === 'fill') continue;
          if (!palette.has(colour)) found.push(`outside the palette: ${where}`);
          else if (marks.has(colour) && !el.closest('[data-stolen="true"]')) found.push(`orange without stolen money: ${where}`);
          else if (states.has(colour) && (!el.closest('[data-tone], .field-error, [aria-invalid="true"], .drop') || el.closest('table'))) {
            found.push(`status colour outside a message: ${where}`);
          }
        }
      }
    }
    return [...new Set(found)].slice(0, 20);
  }, THEMES[theme]);
}

const pickDisputed = async (page: Page) => {
  await page.goto('check');
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '4. Your request' })).toBeVisible();
};

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    // Without motion no colour is caught half way between two others.
    test.use({ colorScheme: theme, contextOptions: { reducedMotion: 'reduce' } });

    for (const path of [...PAGES, 'demo?step=3', 'demo?step=6', 'demo?step=8']) {
      test(`/${path} keeps to the palette, with orange for stolen money`, async ({ page }) => {
        await page.goto(path);
        await settled(page, path);
        if (path.includes('step=')) await atStep(page, Number(path.split('=')[1]));
        if (path === '') await page.getByRole('button', { name: 'Oldest money leaves first' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await strays(page, theme)).toEqual([]);
      });
    }

    test('the checker result keeps to the palette, with orange for disputed money', async ({ page }) => {
      await pickDisputed(page);
      expect(await strays(page, theme)).toEqual([]);
    });

    test('red is used only for what needs fixing', async ({ page }) => {
      await pickDisputed(page);
      await page.getByLabel(/bank says is disputed/).fill('901');
      await page.getByLabel(/Last 4 digits/).fill('12');
      await expect(page.getByRole('heading', { name: 'Fix these first' })).toBeVisible();
      expect(await strays(page, theme)).toEqual([]);
    });

    test('presenter view, notes and the table keep to the palette too', async ({ page }) => {
      await page.goto('demo?step=6');
      await atStep(page, 6);
      await page.getByRole('button', { name: 'View as table' }).click();
      await page.getByRole('button', { name: 'Notes' }).click();
      await page.keyboard.press('Tab');
      await page.keyboard.press('p');
      await expect(page.getByRole('table', { name: 'Accounts the money reached' })).toBeVisible();
      expect(await strays(page, theme)).toEqual([]);
    });
  });
}

test('nothing is orange before the fraud is reported', async ({ page }) => {
  await page.goto('demo?step=4');
  await atStep(page, 4);
  await expect(page.locator('[data-stolen]')).toHaveCount(0);
  for (const line of await page.locator('.trail-line').all()) {
    await expect(line).toHaveCSS('stroke', 'rgb(116, 116, 112)');
  }
});
