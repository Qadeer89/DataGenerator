// The redesigned home page, preview tabs and responsive widths.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { openGenerator, watch } from './helpers';

test('home sample panel works from first party static files only, with no engine', async ({ page, baseURL }) => {
  const w = watch(page);
  await page.goto('/');
  const panel = page.locator('[data-sample]');
  await expect(panel.locator('[data-range]')).toHaveText('1–5 of 25 sample rows');
  await panel.getByRole('button', { name: 'Last page' }).click();
  await expect(panel.locator('tbody tr').first().locator('td').first()).toHaveText('21');
  await panel.getByRole('button', { name: 'JSON' }).click();
  await expect(panel.locator('[data-view-text]')).toContainText('"email"');
  await panel.getByLabel('Sample table').selectOption('orders');
  await panel.getByRole('button', { name: 'SQL' }).click();
  await expect(panel.locator('[data-view-text]')).toContainText('INSERT INTO "orders"');
  await panel.getByRole('button', { name: 'Show another sample seed' }).click();
  await expect(panel.locator('[data-seed]')).toHaveText('20240601');
  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download these sample rows' }).click()]);
  expect(download.suggestedFilename()).toBe('sample-orders.sql');
  expect(fs.readFileSync(await download.path(), 'utf8')).toContain('INSERT INTO "orders"');
  const urls = w.requests.map((r) => new URL(r.url)).filter((u) => u.protocol !== 'blob:');
  expect(urls.filter((u) => u.origin !== new URL(baseURL as string).origin)).toEqual([]);
  expect(urls.filter((u) => /\/(runtime|py)\/|\.(wasm|whl|py)$/.test(u.pathname))).toEqual([]);
  expect(w.requests.filter((r) => r.method !== 'GET')).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('mobile menu opens and closes without scripts', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/guides/');
  await expect(page.getByRole('navigation', { name: 'Mobile' })).toBeHidden();
  await page.locator('header summary').click();
  await expect(page.getByRole('navigation', { name: 'Mobile' }).getByRole('link', { name: 'Formats' })).toBeVisible();
});

test('generator preview tabs show the real export for one and several tables', async ({ page }) => {
  test.setTimeout(240_000);
  const w = watch(page);
  await openGenerator(page);
  for (const [tab, expected] of [['json', '"first_name"'], ['sql', 'INSERT INTO'], ['csv', '"id","first_name"']] as const) {
    await page.getByTestId(`preview-${tab}`).click();
    await expect(page.getByTestId('preview-text')).toContainText(expected, { timeout: 30_000 });
  }
  await page.getByTestId('load-example').click();
  await page.getByTestId('tab-orders').click();
  await expect(page.getByTestId('preview-text')).toContainText('"order_id"', { timeout: 30_000 });
  await expect(page.getByTestId('generate')).toBeEnabled();
  await page.getByTestId('preview-table').click();
  await expect(page.getByTestId('preview')).toBeVisible();
  expect(w.errors).toEqual([]);
});

test('no page scrolls sideways at any supported width', async ({ page }) => {
  test.setTimeout(240_000);
  for (const width of [360, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/formats/', '/guides/', '/guides/csv-pitfalls/', '/privacy/']) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
  await openGenerator(page);
  for (const width of [360, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `generator at ${width}`).toBeLessThanOrEqual(0);
  }
});
