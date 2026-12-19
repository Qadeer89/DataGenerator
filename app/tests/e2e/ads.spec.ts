// Advertising and consent, on the test build from scripts/build-ads.mjs (dummy publisher id).
// Every request that would leave this machine is intercepted; nothing reaches Google.
import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { startServer } from '../../scripts/serve.mjs';

let server: Awaited<ReturnType<typeof startServer>>;
test.beforeAll(async () => {
  server = await startServer({ root: path.resolve(import.meta.dirname, '..', '..', 'dist-ads'), ads: true });
});
test.afterAll(async () => server.close());

async function open(page: Page, url: string, mode: 'stub' | 'block' = 'stub') {
  const external: string[] = [];
  await page.route((u) => u.hostname !== '127.0.0.1', (route) => {
    external.push(route.request().url());
    return mode === 'block' ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await page.goto(server.origin + url);
  return external;
}
const GUIDE = '/guides/pattern-fields/';
const settle = (page: Page) => page.waitForTimeout(700);

test('nothing from Google loads before a choice, and reject keeps it that way', async ({ page }) => {
  const external = await open(page, GUIDE);
  await expect(page.locator('#consent')).toBeVisible();
  await expect(page.locator('[data-ad-box]')).toBeHidden();
  await settle(page);
  expect(external).toEqual([]);
  await page.locator('#consent-reject').click();
  await page.reload();
  await settle(page);
  await expect(page.locator('#consent')).toBeHidden();
  expect(external).toEqual([]);
});

test('accept loads ads once with a label and privacy link; withdrawing stops them', async ({ page }) => {
  const external = await open(page, GUIDE);
  await page.locator('#consent-accept').click();
  await expect(page.locator('[data-ad-box]')).toBeVisible();
  await expect(page.locator('[data-ad-box]')).toContainText('Advertisement');
  await expect(page.locator('[data-ad-box] a')).toHaveAttribute('href', '/privacy-policy/');
  await expect.poll(() => external.filter((u) => u.includes('adsbygoogle.js')).length).toBe(1);
  await page.locator('[data-ad-choices]').click();
  await page.locator('#consent-reject').click();
  await page.waitForLoadState('load');
  external.length = 0;
  await page.reload();
  await settle(page);
  expect(external).toEqual([]);
});

test('Global Privacy Control counts as reject', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true }));
  const external = await open(page, GUIDE);
  await settle(page);
  await expect(page.locator('#consent')).toBeHidden();
  expect(external).toEqual([]);
});

test('no ads while another tab still holds an export file in browser storage', async ({ page }) => {
  const external = await open(page, '/privacy/');
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('tdg-staging', { create: true });
    await dir.getFileHandle('held.part', { create: true });
    await new Promise<void>((ready) => void navigator.locks.request('tdg-run-held', () => new Promise<void>(() => ready())));
    localStorage.setItem('tdg-ad-consent', 'granted');
  });
  const other = await page.context().newPage();
  const seen = await open(other, GUIDE);
  await settle(other);
  expect([...external, ...seen]).toEqual([]);
});

test('generator, legal and listing pages never carry ads, even after consent', async ({ page }) => {
  const external = await open(page, GUIDE);
  await page.locator('#consent-accept').click();
  await expect.poll(() => external.length, { timeout: 20_000 }).toBe(1);
  external.length = 0;
  for (const url of ['/generator/', '/', '/guides/', '/about/', '/contact/', '/privacy-policy/', '/terms/', '/formats/']) {
    const res = await page.goto(server.origin + url);
    expect(res?.headers()['content-security-policy'], url).toContain("connect-src 'self';");
    expect(res?.headers()['content-security-policy'], url).not.toContain('unsafe-inline');
    expect(await page.locator('#ad-config, #consent, [data-ad-box]').count(), url).toBe(0);
  }
  await page.goto(server.origin + '/generator/');
  await expect(page.getByTestId('engine-status')).toContainText('Engine ready', { timeout: 150_000 });
  expect(external).toEqual([]);
});

test('with ad requests blocked, guides stay readable and the generator works', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await open(page, GUIDE, 'block');
  await page.locator('#consent-accept').click();
  await expect(page.locator('article h1')).toBeVisible();
  await page.goto(server.origin + '/generator/');
  await expect(page.getByTestId('engine-status')).toContainText('Engine ready', { timeout: 150_000 });
  const dl = page.waitForEvent('download');
  await page.getByTestId('generate').click();
  expect((await dl).suggestedFilename()).toBe('customers.csv');
});
