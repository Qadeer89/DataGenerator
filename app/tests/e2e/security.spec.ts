import { test, expect } from '@playwright/test';
import { toSpec } from '../../src/lib/examples';
import { makeField } from '../../src/lib/field-meta';
import { FORMAT_IDS } from '../../src/lib/formats';
import type { TField } from '../../src/lib/schema';
import { openGenerator, watch } from './helpers';

const CANARY = 'CANARY7f3a91';
const PAYLOADS = [`<script>window.__pwned=1</script>${CANARY}`, `<img src=x onerror=window.__pwned=1>${CANARY}`, `javascript:window.__pwned=1//${CANARY}`, `"><svg onload=window.__pwned=1>${CANARY}`];
const hostile = () => toSpec(5, 'csv', [{ id: 1, name: 'customers', rows: 50, fields: [makeField('sequence', 1, 'id'), { ...makeField('enum', 2, 'v'), values: PAYLOADS } as TField] }]);
const load = (body: string) => ({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(body) });

// Two halves, each with its own page: Chrome holds back the 11th automatic download of one page (anchor fallback only).
for (const [part, formats] of [[1, FORMAT_IDS.slice(0, 8)], [2, FORMAT_IDS.slice(8)]] as const) test(`hostile values stay text and nothing leaves the device, formats part ${part}`, async ({ page, baseURL }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  const w = watch(page);
  page.on('dialog', () => { throw new Error('a dialog opened'); });
  await openGenerator(page);
  await page.getByTestId('schema-file').setInputFiles(load(JSON.stringify(hostile())));
  await expect(page.getByTestId('preview')).toContainText('<script>window.__pwned=1</script>');
  for (const format of formats) {
    await page.selectOption('#format', format);
    const dl = page.waitForEvent('download');
    await page.getByTestId('generate').click();
    await dl;
  }
  expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('img[src="x"], svg[onload]').count()).toBe(0);
  const origin = new URL(baseURL as string).origin;
  const bad = w.requests.filter((r) => !(r.url.startsWith(origin) || r.url.startsWith(`blob:${origin}`)) || r.method !== 'GET' || r.body !== '' || r.url.includes(CANARY));
  expect(bad).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('malicious schema files are refused and leave the page working', async ({ page }) => {
  await openGenerator(page);
  const good = JSON.stringify(hostile());
  for (const bad of [good.replace('{', '{"__proto__":{"polluted":1},'), good.replace('"customers"', '"__proto__"'), good.replace('"customers"', '"../../x"'), '['.repeat(100_000), 'PK\u0003\u0004']) {
    await page.getByTestId('schema-file').setInputFiles(load(bad));
    await expect(page.getByTestId('schema-msg')).toContainText(/not valid|not a schema|too large/i);
  }
  expect(await page.evaluate(() => ({} as Record<string, unknown>).polluted)).toBeUndefined();
  await expect(page.getByTestId('generate')).toBeEnabled();
});

test('the page policy blocks eval and off-origin requests, and device names download safely', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openGenerator(page);
  const blocked = await page.evaluate(async () => {
    const violations: string[] = [];
    document.addEventListener('securitypolicyviolation', (e) => violations.push(e.effectiveDirective));
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.body.appendChild(s);
    await fetch('https://example.invalid/').catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
    return { inline: (window as { __inline?: number }).__inline ?? null, violations };
  });
  expect(blocked.inline).toBeNull();
  expect(blocked.violations).toEqual(expect.arrayContaining(['script-src-elem', 'connect-src']));
  await page.fill('#table-name', 'CON');
  const dl = page.waitForEvent('download');
  await page.getByTestId('generate').click();
  expect((await dl).suggestedFilename()).toBe('CON-table.csv');
});
