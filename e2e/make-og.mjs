// Renders web/public/og.png, the picture a shared link shows: demo step 6 at 1200 by 630.
// Run with `make og` after a change to how the demo looks.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const BASE = 'http://localhost:4176/frostline/';
const server = spawn('npx', ['vite', 'preview', '--port', '4176', '--strictPort'], {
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
  // A desktop window of the same shape, scaled so the picture comes out 1200 by 630.
  const page = await browser.newPage({ viewport: { width: 1440, height: 756 }, deviceScaleFactor: 1200 / 1440 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}demo?step=6`);
  await page.getByText('Holding only the stolen money locks').waitFor();
  await page.getByText(/^9,\d{3}\/s$/).waitFor(); // the simulator is running, not still loading
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: new URL('../web/public/og.png', import.meta.url).pathname });
} finally {
  await browser?.close();
  process.kill(-server.pid);
}
console.log('web/public/og.png written');
