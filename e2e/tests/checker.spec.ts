// The checker in real browsers. The shared fixture also fails any of these tests
// if a single request leaves the site.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './support';

const figure = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::p[1]');

async function pickFromSample(page: Page) {
  await page.getByRole('button', { name: 'Try it with a sample' }).click();
  await page.getByRole('checkbox', { name: /700000000003/ }).check();
  await expect(page.getByRole('heading', { name: '3. Result' })).toBeVisible();
}

test('the sample holds 900 and releases 11,550', async ({ page }) => {
  await page.goto('check');
  await pickFromSample(page);
  await expect(figure(page, 'Ask to hold')).toHaveText('₹900');
  await expect(figure(page, 'Ask to release')).toHaveText('₹11,550');
  await expect(page.getByTestId('range')).toHaveText(
    'Depending on the rule, between ₹0 and ₹900 of the disputed money is still in this account.',
  );
});

test('the printed page carries every number shown on screen', async ({ page }) => {
  await page.goto('check');
  await pickFromSample(page);
  const numbers = async () => {
    const text = await page.locator('main').innerText();
    return new Set(text.match(/₹[\d,]+(\.\d\d)?/g) ?? []);
  };
  const onScreen = await numbers();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('printed-letter')).toBeVisible();
  await expect(page.getByLabel(/Your request\. Edit/)).toBeHidden();
  const printed = await numbers();
  expect([...onScreen].filter((n) => !printed.has(n))).toEqual([]);
  expect(onScreen.size).toBeGreaterThan(5);
});

test('reads an Excel file chosen from disk', async ({ page }) => {
  await page.goto('check');
  await page.getByLabel(/Statement file/).setInputFiles({
    name: 'statement.csv',
    mimeType: 'text/csv',
    buffer: readFileSync(new URL('../../fixtures/checker/utf16.csv', import.meta.url)),
  });
  await expect(page.getByRole('list', { name: 'Incoming payments' }).getByRole('checkbox')).toHaveCount(3);
});

test('the statement never leaves the tab, and leaving forgets it', async ({ page }) => {
  await page.goto('check');
  // The theme is the one thing the site saves. Choose one, so that there is something to allow.
  await page.getByRole('radio', { name: 'Dark' }).check();
  const sent: string[] = [];
  page.context().on('request', (r) => {
    if (r.method() !== 'GET' || r.postData() !== null || r.url().includes('700000000003')) sent.push(r.url());
  });
  await pickFromSample(page);
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['frostline-theme']);
  expect(await page.evaluate(() => localStorage.getItem('frostline-theme'))).toBe('dark');
  expect(await page.evaluate(() => sessionStorage.length + document.cookie.length)).toBe(0);
  await page.getByRole('link', { name: 'Proof' }).click();
  await expect(page.getByRole('heading', { name: /two official examples/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: '1. Add your statement' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Incoming payments' })).toHaveCount(0);
});

test('works with the internet switched off', async ({ page, context }) => {
  await page.goto('check');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
    }
  });
  await context.setOffline(true);
  await page.reload();
  await pickFromSample(page);
  await expect(figure(page, 'Ask to release')).toHaveText('₹11,550');
  await context.setOffline(false);
});
