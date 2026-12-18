import { test, expect, type Page } from '@playwright/test';
import { DEFAULT_FIELDS } from '../../src/lib/field-meta';
import { crc32, generate, nativeReference, openGenerator, setRowsAndFormat, watch } from './helpers';

const specFor = (rows: number, format: 'csv' | 'json', fields: unknown[] = DEFAULT_FIELDS) => ({
  version: 2, seed: 20240601, format, csv: { nullValue: '', formulaGuard: true }, tables: [{ id: 1, name: 'customers', rows, fields }],
});
// The exit criterion needs the default OPFS path, so remove the picker the way Firefox and Safari lack it.
const withoutPicker = async (page: Page) => page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });

test.describe('Phase 1 exit criteria', () => {
  test('loads under the strict CSP with no console errors and shows a preview', async ({ page }) => {
    const w = watch(page);
    await openGenerator(page);
    await expect(page.getByTestId('preview').locator('th')).toHaveCount(DEFAULT_FIELDS.length);
    await expect(page.getByTestId('preview').locator('tbody tr')).toHaveCount(10);
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('100,000 rows CSV: byte-identical to the native reference, valid, private', async ({ page }) => {
    await withoutPicker(page);
    const w = watch(page);
    await openGenerator(page);
    await setRowsAndFormat(page, 100_000, 'csv');
    const { file } = await generate(page);
    await expect(page.getByTestId('run-done')).toContainText('browser storage', { timeout: 30_000 });

    const ref = nativeReference(specFor(100_000, 'csv'));
    expect(file.length).toBe(ref.bytes);
    expect(crc32(file)).toBe(ref.crc32);
    expect(await page.getByTestId('bytes').innerText()).toBe(String(ref.bytes));
    expect(await page.getByTestId('crc32').innerText()).toBe(ref.crc32.toString(16).padStart(8, '0'));

    const lines = file.toString('utf8').split('\n');
    expect(lines.pop()).toBe('');
    expect(lines.length).toBe(100_001);
    expect(lines[0]).toBe(DEFAULT_FIELDS.map((f) => `"${f.name}"`).join(','));
    expect(lines[100_000]!.startsWith('100000,')).toBe(true);

    // privacy canary: only same-origin GETs, no request carries anything but static file requests
    const origin = new URL(page.url()).origin;
    for (const r of w.requests) {
      if (r.url.startsWith('blob:') || r.url.startsWith('data:')) continue;
      expect(r.url.startsWith(origin), `off-origin request: ${r.url}`).toBe(true);
      expect(r.method, r.url).toBe('GET');
      expect(r.body).toBe('');
    }
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('100,000 rows JSON parses and matches the native reference', async ({ page }) => {
    await withoutPicker(page);
    await openGenerator(page);
    await setRowsAndFormat(page, 100_000, 'json');
    const { file } = await generate(page);
    const ref = nativeReference(specFor(100_000, 'json'));
    expect(crc32(file)).toBe(ref.crc32);
    const j = JSON.parse(file.toString('utf8')) as Record<string, unknown>[];
    expect(j.length).toBe(100_000);
    expect(new Set(j.map((r) => r.email)).size).toBe(100_000);
    expect(j[99_999]!.id).toBe(100_000);
  });

  test('canary values are never sent anywhere', async ({ page }) => {
    await withoutPicker(page);
    const w = watch(page);
    await openGenerator(page);
    // an enum field whose only value is a canary; it ends up in every row and in the preview
    await page.selectOption('#add-type', 'enum');
    await page.getByRole('button', { name: 'Add field' }).click();
    const last = page.locator('textarea').last();
    await last.fill('CANARY_7c1f_PRIVATE');
    await expect(page.getByTestId('preview')).toContainText('CANARY_7c1f_PRIVATE', { timeout: 20_000 });
    await setRowsAndFormat(page, 20_000, 'csv');
    const { file } = await generate(page);
    expect(file.toString('utf8')).toContain('CANARY_7c1f_PRIVATE');
    for (const r of w.requests) {
      expect(r.url).not.toContain('CANARY');
      expect(r.body).not.toContain('CANARY');
    }
  });

  test('same seed gives the same file twice, a different seed does not', async ({ page }) => {
    await withoutPicker(page);
    await openGenerator(page);
    await setRowsAndFormat(page, 5_000, 'csv');
    const a = (await generate(page)).file;
    await expect(page.getByTestId('run-done')).toBeVisible();
    const b = (await generate(page)).file;
    expect(crc32(a)).toBe(crc32(b));
    await page.fill('#seed', '99');
    const c = (await generate(page)).file;
    expect(crc32(c)).not.toBe(crc32(a));
  });
});

test.describe('safety behaviour', () => {
  test('invalid schema disables Generate and explains why', async ({ page }) => {
    await openGenerator(page);
    await page.locator('#f2-name').fill('id');
    await expect(page.getByTestId('generate')).toBeDisabled();
    await expect(page.getByRole('alert').first()).toContainText('Duplicate field name');
    await page.locator('#f2-name').fill('first_name');
    await expect(page.getByTestId('generate')).toBeEnabled();
  });

  test('row limit and unique range are enforced in the UI', async ({ page }) => {
    await openGenerator(page);
    await page.fill('#table-rows', '5000000');
    await expect(page.getByTestId('generate')).toBeDisabled();
    await expect(page.getByRole('alert').first()).toContainText('1000000');
    await page.fill('#table-rows', '1000');
    await page.selectOption('#add-type', 'integer');
    await page.getByRole('button', { name: 'Add field' }).click();
    await page.locator('#f100-max').fill('10');
    await page.getByLabel('Unique values').last().check();
    await expect(page.getByTestId('generate')).toBeDisabled();
    await expect(page.getByRole('alert').last()).toContainText('unique rows');
  });

  test('cancel stops the run and leaves no staging file', async ({ page }) => {
    await withoutPicker(page);
    await openGenerator(page);
    await setRowsAndFormat(page, 1_000_000, 'csv');
    await page.getByTestId('generate').click();
    await expect(page.getByRole('progressbar')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('run-status')).toContainText('Cancelled', { timeout: 30_000 });
    const left = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      try { const d = await root.getDirectoryHandle('tdg-staging'); const n: string[] = []; for await (const [k] of d.entries()) n.push(k); return n; } catch { return []; }
    });
    expect(left).toEqual([]);
    await expect(page.getByTestId('generate')).toBeEnabled();
  });

  test('memory fallback works for small output and refuses big output clearly', async ({ page }) => {
    await withoutPicker(page);
    await openGenerator(page);
    await page.selectOption('#storage', 'memory');
    await setRowsAndFormat(page, 20_000, 'csv');
    const { file } = await generate(page);
    await expect(page.getByTestId('run-done')).toContainText('memory');
    expect(file.toString('utf8').split('\n').length).toBe(20_002);
    await page.selectOption('#add-type', 'uuid');
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Add field' }).click();
    await setRowsAndFormat(page, 1_000_000, 'csv');
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('run-failed')).toContainText('256 MB');
    await page.selectOption('#storage', 'auto');
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('run-status')).toContainText(/rows|Done/, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('orphaned staging files are removed on load, files of live tabs are kept', async ({ browser }) => {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const a = await ctx.newPage();
    await a.goto('/privacy/');
    await a.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const d = await root.getDirectoryHandle('tdg-staging', { create: true });
      for (const n of ['deadbeef.part', 'alive01.part']) { const h = await d.getFileHandle(n, { create: true }); const w = await h.createWritable(); await w.write('x'); await w.close(); }
      (window as unknown as { __rel: () => void }).__rel = await new Promise<() => void>((res) => { void navigator.locks.request('tdg-run-alive01', () => new Promise<void>((r) => res(() => r()))); });
    });
    const b = await ctx.newPage();
    await openGenerator(b);
    await expect.poll(async () => b.evaluate(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('tdg-staging');
      const n: string[] = []; for await (const [k] of d.entries()) n.push(k); return n.sort();
    }), { timeout: 15_000 }).toEqual(['alive01.part']);
    await ctx.close();
  });
});

test.describe('file picker sink', () => {
  test('streams through the writable stream of a picked file (picker faked with an OPFS handle)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'showSaveFilePicker exists only in Chromium; the native dialog itself cannot be automated');
    await page.addInitScript(() => {
      (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = async (o: { suggestedName: string }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle('picked-' + o.suggestedName, { create: true });
      };
    });
    await openGenerator(page);
    await setRowsAndFormat(page, 30_000, 'csv');
    await page.getByTestId('generate').click();
    await expect(page.getByTestId('run-done')).toContainText('file you picked', { timeout: 60_000 });
    const info = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory(); const f = await (await root.getFileHandle('picked-customers.csv')).getFile();
      const buf = new Uint8Array(await f.arrayBuffer()); let c = 0xffffffff; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
      return { size: f.size, crc: (c ^ 0xffffffff) >>> 0 };
    });
    const ref = nativeReference(specFor(30_000, 'csv'));
    expect(info).toEqual({ size: ref.bytes, crc: ref.crc32 });
  });
});
