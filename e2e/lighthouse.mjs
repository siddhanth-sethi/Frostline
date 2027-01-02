// A limit on every build: Lighthouse accessibility at least 95 and performance at least 90.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';

const BASE = 'http://localhost:4174/Frostline/';
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], {
  cwd: new URL('../web', import.meta.url).pathname,
  stdio: 'ignore',
  detached: true,
});
let chrome;
let failed = false;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(BASE)).ok) break;
    } catch {
      if (i > 50) throw new Error('the preview server did not start');
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  chrome = await launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox'] });
  for (const path of ['', 'demo', 'try', 'proof', 'check', 'lab']) {
    const { lhr } = await lighthouse(BASE + path, { port: chrome.port, onlyCategories: ['accessibility', 'performance'] }, desktop);
    const a11y = Math.round(lhr.categories.accessibility.score * 100);
    const perf = Math.round(lhr.categories.performance.score * 100);
    console.log(`/${path}: accessibility ${a11y}, performance ${perf}`);
    if (a11y < 95 || perf < 90) failed = true;
  }
} finally {
  await chrome?.kill();
  process.kill(-server.pid);
}
process.exit(failed ? 1 : 0);
