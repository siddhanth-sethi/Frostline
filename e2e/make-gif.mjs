// Records the demo as assets/demo.gif, about 20 seconds long: `make gif`.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const BASE = 'http://localhost:4175/Frostline/';
// A desktop-sized window, so the whole trail is in view, scaled down to keep the file small.
const WIDTH = 1440;
const HEIGHT = 900;
const SCALE = 0.75;

const server = spawn('npx', ['vite', 'preview', '--port', '4175', '--strictPort'], {
  cwd: new URL('../web', import.meta.url).pathname,
  stdio: 'ignore',
  detached: true,
});
const gif = GIFEncoder();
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
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: SCALE });
  const frame = async (delay) => {
    const png = PNG.sync.read(await page.screenshot());
    const palette = quantize(png.data, 64);
    gif.writeFrame(applyPalette(png.data, palette), png.width, png.height, { palette, delay });
  };

  await page.goto(`${BASE}demo`);
  await page.getByText('20,000 made-up accounts').waitFor();
  await page.waitForTimeout(1200);
  await frame(1800);
  const next = async () => page.keyboard.press('ArrowRight');
  for (const [step, hold] of [[2, 2200], [3, 2800], [4, 2200]]) {
    await next();
    await page.getByText(`Step ${step} of 8`).waitFor();
    await page.waitForTimeout(300);
    await frame(hold);
  }
  await next(); // the report: the trail draws a layer at a time
  for (let i = 0; i < 8; i++) {
    await frame(180);
    await page.waitForTimeout(100);
  }
  await frame(1500);
  for (const [step, hold] of [[6, 3500], [7, 3000], [8, 3500]]) {
    await next();
    await page.getByText(`Step ${step} of 8`).waitFor();
    await page.waitForTimeout(step === 8 ? 2200 : 500);
    await frame(hold);
  }
} finally {
  await browser?.close();
  process.kill(-server.pid);
}
gif.finish();
const out = new URL('../assets/demo.gif', import.meta.url);
writeFileSync(out, gif.bytes());
console.log(`assets/demo.gif: ${(gif.bytes().length / 1024).toFixed(0)} KB`);
