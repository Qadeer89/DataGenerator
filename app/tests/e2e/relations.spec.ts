import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generate, nativeReference, openGenerator, selectTable, verifyFk, watch } from './helpers';
import { shopExample, toSpec } from '../../src/lib/examples';
import type { TTable } from '../../src/lib/schema';

const withoutPicker = async (page: Page) => page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
const crcOf = (n: number) => n.toString(16).padStart(8, '0');

async function loadShop(page: Page, customers: number, format: 'csv' | 'json') {
  await page.getByTestId('load-example').click();
  await selectTable(page, 'customers');
  await page.fill('#table-rows', String(customers));
  await page.selectOption('#format', format);
}

test.describe('Phase 2 exit criterion: customers and orders with valid foreign keys', () => {
  test('100,000 customers + 500,000 orders: every foreign key valid (independent script), output equals native reference', async ({ page }) => {
    test.setTimeout(600_000);
    await withoutPicker(page);
    const w = watch(page);
    await openGenerator(page);
    await loadShop(page, 100_000, 'csv');
    await selectTable(page, 'orders');
    await page.selectOption('#count-mode', 'fixed');
    await page.fill('#count-n', '5');
    await expect(page.getByTestId('table-rows-info')).toContainText('500,000');
    const { download } = await generate(page);
    const zipPath = await download.path();
    expect(download.suggestedFilename()).toBe('test-data-csv.zip');
    await expect(page.getByTestId('run-done')).toContainText('600,000 rows');

    const v = verifyFk(zipPath);
    test.info().annotations.push({ type: 'fk-report', description: JSON.stringify(v.report) });
    expect(v.ok, JSON.stringify(v.report)).toBe(true);
    expect(v.report).toMatchObject({ zip_ok: true, customers: 100_000, orders: 500_000, fk_missing: 0, lookup_mismatch: 0, date_before_signup: 0, order_ids_unique: true, customer_ids_unique: true, parents_with_orders: 100_000, min_per_parent: 5, max_per_parent: 5 });

    const ex = shopExample(100_000);
    (ex.tables[1] as TTable).perParent = { parent: 1, via: 12, count: { mode: 'fixed', n: 5 } };
    const ref = nativeReference(toSpec(ex.seed, 'csv', ex.tables));
    expect(ref.tables.map((t) => t.rows)).toEqual([100_000, 500_000]);
    for (const t of ref.tables) {
      expect(await page.getByTestId(`crc-${t.name}`).innerText()).toBe(crcOf(t.crc32));
    }
    const origin = new URL(page.url()).origin;
    for (const r of w.requests) {
      if (r.url.startsWith('blob:') || r.url.startsWith('data:')) continue;
      expect(r.url.startsWith(origin), `off-origin request: ${r.url}`).toBe(true);
      expect(r.method, r.url).toBe('GET');
      expect(r.body).toBe('');
    }
    expect(w.errors, w.errors.join('\n')).toEqual([]);
  });

  test('JSON with a variable number of orders per customer (1 to 9) keeps every key valid', async ({ page }) => {
    test.setTimeout(300_000);
    await withoutPicker(page);
    await openGenerator(page);
    await loadShop(page, 20_000, 'json');
    const { download } = await generate(page);
    expect(download.suggestedFilename()).toBe('test-data-json.zip');
    const v = verifyFk(await download.path());
    expect(v.ok, JSON.stringify(v.report)).toBe(true);
    expect(v.report).toMatchObject({ customers: 20_000, fk_missing: 0, lookup_mismatch: 0, date_before_signup: 0, parents_with_orders: 20_000, min_per_parent: 1, max_per_parent: 9 });
    const ex = shopExample(20_000);
    const ref = nativeReference(toSpec(ex.seed, 'json', ex.tables));
    for (const t of ref.tables) expect(await page.getByTestId(`crc-${t.name}`).innerText()).toBe(crcOf(t.crc32));
    expect(ref.tables[1]!.rows).toBe(Number((await page.getByTestId('run-done').innerText()).match(/([\d,]+) rows,/)![1]!.replace(/,/g, '')) - 20_000);
  });

  test('extracting the ZIP gives the same bytes as the native files', async ({ page }) => {
    await withoutPicker(page);
    await openGenerator(page);
    await loadShop(page, 3_000, 'csv');
    const { file } = await generate(page);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdg-ref-'));
    try {
      const ex = shopExample(3_000);
      const ref = nativeReference(toSpec(ex.seed, 'csv', ex.tables), dir);
      let total = 0;
      for (const t of ref.tables) total += fs.statSync(path.join(dir, t.file)).size;
      // stored ZIP: the file bytes appear verbatim inside the archive
      for (const t of ref.tables) expect(file.includes(fs.readFileSync(path.join(dir, t.file)))).toBe(true);
      expect(file.length).toBeGreaterThan(total);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

test.describe('tables, relations and schema files in the UI', () => {
  test('a new table can be tied to another table and gets a reference field', async ({ page }) => {
    await openGenerator(page);
    await page.getByTestId('add-table').click();
    await page.fill('#table-name', 'orders');
    await page.selectOption('#table-mode', { label: 'Rows for each row of customers' });
    await expect(page.getByTestId('table-config')).toContainText('About 3,000 rows');
    await expect(page.locator('#f102-name')).toHaveValue('customers_id');
    await expect(page.getByTestId('generate')).toBeEnabled();
    await expect(page.getByTestId('preview')).toContainText('customers_id', { timeout: 20_000 });
    const firstFk = await page.getByTestId('preview').locator('tbody tr').first().locator('td').first().innerText();
    expect(firstFk).toBe('1');
    // deleting the parent table removes the dependency instead of leaving a broken schema
    await selectTable(page, 'customers');
    await page.getByRole('button', { name: 'Delete this table' }).click();
    await expect(page.getByTestId('generate')).toBeEnabled();
    await expect(page.getByTestId('tab-orders')).toBeVisible();
    await expect(page.getByTestId('tab-customers')).toHaveCount(0);
  });

  test('a cycle between tables is rejected with a clear message', async ({ page }) => {
    await openGenerator(page);
    await page.getByTestId('load-example').click();
    await selectTable(page, 'customers');
    await page.selectOption('#add-type', 'reference');
    await page.getByRole('button', { name: 'Add field' }).click();
    await expect(page.getByTestId('generate')).toBeDisabled();
    await expect(page.getByRole('alert').first()).toContainText('cycle');
  });

  test('a rule changes values and the preview shows it', async ({ page }) => {
    await openGenerator(page);
    await page.selectOption('#add-type', 'enum');
    await page.getByRole('button', { name: 'Add field' }).click();
    await page.locator('textarea').last().fill('a\nb');
    await page.selectOption('#add-type', 'integer');
    await page.getByRole('button', { name: 'Add field' }).click();
    const card = page.locator('li[data-testid="field-integer"]');
    await card.getByRole('button', { name: 'Add rule' }).click();
    const rule = card.getByTestId('rule');
    await rule.getByLabel('When field').selectOption({ label: 'enum' });
    await rule.getByLabel('Condition').selectOption('eq');
    await rule.getByLabel('Value', { exact: true }).first().fill('a');
    await rule.getByLabel('Then').selectOption('set_value');
    await rule.getByLabel('Value', { exact: true }).last().fill('-1');
    await expect(page.getByTestId('generate')).toBeEnabled();
    await expect.poll(async () => page.getByTestId('preview').locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
      const c = [...tr.querySelectorAll('td')].map((td) => td.textContent); return [c[c.length - 2], c[c.length - 1]];
    }).every(([e, n]) => (e === 'a' ? n === '-1' : n !== '-1')) && trs.length === 10), { timeout: 20_000 }).toBe(true);
    await rule.getByRole('button', { name: /Remove rule/ }).click();
    await expect(card.getByTestId('rule')).toHaveCount(0);
  });

  test('schema save, reload and load restores the same schema; a v1 file migrates; bad files are refused', async ({ page }) => {
    await openGenerator(page);
    await page.getByTestId('load-example').click();
    await selectTable(page, 'customers');
    await page.fill('#table-rows', '777');
    const dl = page.waitForEvent('download');
    await page.getByTestId('save-schema').click();
    const saved = await dl;
    const p = await saved.path();
    const text = fs.readFileSync(p, 'utf8');
    const parsed = JSON.parse(text) as { format: string; spec: { tables: { rows?: number }[] }; engineVersion: string };
    expect(parsed.format).toBe('tdg-schema');
    expect(parsed.engineVersion).toMatch(/^2\./);
    expect(parsed.spec.tables[0]!.rows).toBe(777);
    expect(text).not.toMatch(/@example/); // no generated data inside the schema

    await page.reload();
    await expect(page.getByTestId('engine-status')).toContainText('Engine ready', { timeout: 150_000 });
    await page.getByTestId('schema-file').setInputFiles(p);
    await expect(page.getByTestId('schema-msg')).toContainText('Schema loaded');
    await expect(page.getByTestId('tab-orders')).toBeVisible();
    await expect(page.getByTestId('table-config')).toContainText('777 rows');

    const v1 = { version: 1, seed: 5, rows: 50, format: 'json', csv: { nullValue: '', formulaGuard: true }, table: { name: 'people', fields: [{ id: 1, name: 'id', type: 'sequence', start: 1, step: 1, nullable: false, nullProbability: 0, guard: 'default' }] } };
    await page.getByTestId('schema-file').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) });
    await expect(page.getByTestId('tab-people')).toBeVisible();
    await expect(page.getByTestId('tab-orders')).toHaveCount(0);

    for (const bad of ['not json', '{"version":2}', JSON.stringify({ ...v1, extra: 1 })]) {
      await page.getByTestId('schema-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(bad) });
      await expect(page.getByTestId('schema-msg')).not.toContainText('Schema loaded');
      await expect(page.getByTestId('tab-people')).toBeVisible();
    }
  });
});
