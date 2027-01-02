// The pictures in the readme: the top of the home page, in both themes. Run with `make pictures`.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const BASE = 'http://localhost:4177/Frostline/';
const server = spawn('npx', ['vite', 'preview', '--port', '4177', '--strictPort'], {
  cwd: new URL('../web', import.meta.url).pathname,
  stdio: 'ignore',
  detached: true,
});
let browser;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(BASE)).ok) break;
    } catch {
      if (i > 50) throw new Error('the preview server did not start');
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  browser = await chromium.launch();
  for (const [theme, file] of [['light', 'home.png'], ['dark', 'home-dark.png']]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto(BASE);
    await page.getByRole('img', { name: /A block standing for ₹1,73,000/ }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    // As far as the rule under the opening.
    const opening = await page.locator('.home-top').boundingBox();
    await page.screenshot({
      path: new URL(`../assets/${file}`, import.meta.url).pathname,
      clip: { x: 0, y: 0, width: 1200, height: Math.round(opening.y + opening.height + 32) },
    });
    console.log(`assets/${file} written`);
    await page.close();
  }
} finally {
  await browser?.close();
  process.kill(-server.pid);
}
