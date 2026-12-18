import { test, expect } from '@playwright/test';
import { DEFAULT_FIELDS } from '../../src/lib/field-meta';
import { crc32, generate, nativeReference, openGenerator, setRowsAndFormat } from './helpers';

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
