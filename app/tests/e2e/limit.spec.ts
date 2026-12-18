import { test, expect } from '@playwright/test';
import { DEFAULT_FIELDS } from '../../src/lib/field-meta';
import { crc32, generate, nativeReference, openGenerator, selectTable, setRowsAndFormat, verifyFk } from './helpers';

// The product advertises up to 1,000,000 rows, so the advertised maximum is verified end to end:
// browser output must be byte-identical to the independent native run of the same engine module.
for (const format of ['csv', 'json'] as const) {
  test(`@limit 1,000,000 rows ${format} is byte-identical to the native reference`, async ({ page }) => {
    test.setTimeout(540_000);
    await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
    await openGenerator(page);
    await setRowsAndFormat(page, 1_000_000, format);
    const { file } = await generate(page);
    const done = await page.getByTestId('run-done').innerText();
    test.info().annotations.push({ type: 'result', description: done.replace(/\s+/g, ' ') });
    const ref = nativeReference({ version: 2, seed: 20240601, format, csv: { nullValue: '', formulaGuard: true }, tables: [{ id: 1, name: 'customers', rows: 1_000_000, fields: DEFAULT_FIELDS }] });
    expect(file.length).toBe(ref.bytes);
    expect(crc32(file)).toBe(ref.crc32);
    if (format === 'csv') expect(file.toString('utf8').split('\n').length).toBe(1_000_002);
  });
}

// The largest two-table case: both tables at the per-table maximum of 1,000,000 rows.
test('@limit 2,000,000 rows over two tables keep valid foreign keys', async ({ page }) => {
  test.setTimeout(540_000);
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await openGenerator(page);
  await page.getByTestId('load-example').click();
  await selectTable(page, 'customers');
  await page.fill('#table-rows', '1000000');
  await selectTable(page, 'orders');
  await page.selectOption('#count-mode', 'fixed');
  await page.fill('#count-n', '1');
  const { download } = await generate(page);
  const v = verifyFk(await download.path());
  expect(v.ok, JSON.stringify(v.report)).toBe(true);
  expect(v.report.customers).toBe(1_000_000);
  expect(v.report.orders).toBe(1_000_000);
});
