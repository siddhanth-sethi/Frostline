// Focus is always visible and moves in page order. Chromium only, because Safari's Tab key
// skips links unless the person turns that on.
import { atStep, expect, PAGES, settled, test } from '../support';

for (const path of [...PAGES, 'demo?step=6']) {
  test(`/${path}: Tab visits everything in order, each with a visible outline`, async ({ page }) => {
    await page.goto(path);
    await settled(page, path);
    if (path.includes('step=')) await atStep(page, 6);
    const expected = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input, select, textarea, summary, video[controls], [tabindex="0"]')]
        .filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
        // Tab stops once in a radio group, on the chosen one; theme.spec covers the arrow keys.
        .filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked));
      all.forEach((el, i) => (el.dataset.order = String(i)));
      return all.length;
    });
    const seen: string[] = [];
    // Hours and minutes in a time field, and the buttons of a video, are stops inside one
    // element. Keep pressing until focus leaves it, so that each element is counted once.
    for (let presses = 0; seen.length < expected && presses < expected * 12; presses++) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const s = getComputedStyle(el);
        const composite = el.matches('input[type="time"], video');
        return { order: el.dataset.order ?? el.tagName, composite, outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 };
      });
      if (at.composite && at.order === seen.at(-1)) continue;
      expect(at.outline, `outline on element ${at.order}`).toBe(true);
      seen.push(at.order);
    }
    expect(seen).toEqual(Array.from({ length: expected }, (_, i) => String(i)));
  });
}
