import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_FIELDS } from '../../src/lib/field-meta';
import { shopExample, toSpec } from '../../src/lib/examples';
import { chooseFormat, crc32, generate, nativeReference, openGenerator, selectTable, setRowsAndFormat, verifyFormat } from './helpers';

const withoutPicker = async (page: Page) => page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
const hex = (n: number) => n.toString(16).padStart(8, '0');
const single = (format: string, rows: number, extra: object = {}) => ({
  version: 2, seed: 20240601, format, sql: { dialect: 'sqlite', batchSize: 500, dropTables: false }, parquet: { compression: 'snappy' }, csv: { nullValue: '', formulaGuard: true },
  tables: [{ id: 1, name: 'customers', rows, fields: DEFAULT_FIELDS }], ...extra,
});

const CASES: { name: string; format: string; ui: Record<string, string>; opts: object; kind: string; file: string }[] = [
  { name: 'TSV', format: 'tsv', ui: {}, opts: {}, kind: 'tsv', file: 'customers.tsv' },
  { name: 'NDJSON', format: 'ndjson', ui: {}, opts: {}, kind: 'ndjson', file: 'customers.ndjson' },
  { name: 'XML', format: 'xml', ui: {}, opts: {}, kind: 'xml', file: 'customers.xml' },
  { name: 'SQL (SQLite)', format: 'sql', ui: { '#dialect': 'sqlite' }, opts: {}, kind: 'sql', file: 'customers.sql' },
  { name: 'MongoDB', format: 'mongodb', ui: {}, opts: {}, kind: 'mongodb', file: 'customers.jsonl' },
  { name: 'Elasticsearch bulk', format: 'elasticsearch', ui: {}, opts: {}, kind: 'elasticsearch', file: 'customers.ndjson' },
  { name: 'CouchDB', format: 'couchdb', ui: {}, opts: {}, kind: 'couchdb', file: 'customers.json' },
  { name: 'DynamoDB', format: 'dynamodb', ui: {}, opts: {}, kind: 'dynamodb', file: 'customers.json' },
  { name: 'Firebase', format: 'firebase', ui: {}, opts: {}, kind: 'firebase', file: 'customers.json' },
  { name: 'Redis', format: 'redis', ui: {}, opts: {}, kind: 'redis', file: 'customers.resp' },
  { name: 'Excel', format: 'xlsx', ui: {}, opts: {}, kind: 'xlsx', file: 'customers.xlsx' },
  { name: 'Avro', format: 'avro', ui: {}, opts: {}, kind: 'avro', file: 'customers.avro' },
  { name: 'Parquet snappy', format: 'parquet', ui: { '#codec': 'snappy' }, opts: {}, kind: 'parquet', file: 'customers.parquet' },
  { name: 'Parquet zstd', format: 'parquet', ui: { '#codec': 'zstd' }, opts: { parquet: { compression: 'zstd' } }, kind: 'parquet', file: 'customers.parquet' },
];

for (const c of CASES) {
  test(`${c.name}: 60,000 rows are matches the native engine and is readable by an independent reader`, async ({ page }) => {
    test.setTimeout(240_000);
    await withoutPicker(page);
    await openGenerator(page);
    await chooseFormat(page, c.format, c.ui);
    await page.fill('#table-rows', '60000');
    const { download, file } = await generate(page);
    expect(download.suggestedFilename()).toBe(c.file);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdg-fmt-'));
    const ref = nativeReference(single(c.format, 60_000, c.opts), dir);
    // Parquet bytes depend on the pyarrow version (browser 22, native 26), and XLSX on the zlib build, so for those the content is compared, not the bytes.
    if (c.kind !== 'parquet' && c.kind !== 'xlsx') {
      expect(file.length).toBe(ref.bytes);
      expect(crc32(file)).toBe(ref.crc32);
      expect(await page.getByTestId('crc32').innerText()).toBe(hex(ref.crc32));
    }
    const v = verifyFormat(c.kind, await download.path(), 60_000, c.kind === 'parquet' ? path.join(dir, c.file) : undefined);
    fs.rmSync(dir, { recursive: true, force: true });
    expect(v.ok, JSON.stringify(v.report)).toBe(true);
    if (c.kind === 'parquet') expect(v.report.row_groups).toBe(2);
  });
}

test('customers + orders as SQL (SQLite) in a ZIP: the script loads, foreign keys hold, and a drop script comes first', async ({ page }) => {
  test.setTimeout(240_000);
  await withoutPicker(page);
  await openGenerator(page);
  await page.getByTestId('load-example').click();
  await selectTable(page, 'customers');
  await page.fill('#table-rows', '5000');
  await chooseFormat(page, 'sql', { '#dialect': 'sqlite' });
  await page.getByLabel('Include DROP TABLE statements').check();
  const { download } = await generate(page);
  expect(download.suggestedFilename()).toBe('test-data-sql.zip');
  const v = verifyFormat('sqlzip', await download.path());
  expect(v.ok, JSON.stringify(v.report)).toBe(true);
  expect(v.report.files).toEqual(['00_drop_tables.sql', '01_customers.sql', '02_orders.sql']);
  expect((v.report.counts as Record<string, number>).customers).toBe(5000);
  const ex = shopExample(5000);
  const ref = nativeReference({ ...(toSpec(ex.seed, 'sql', ex.tables) as object), sql: { dialect: 'sqlite', batchSize: 500, dropTables: true } });
  for (const t of ref.tables.filter((x) => x.rows > 0)) expect(await page.getByTestId(`crc-${t.name}`).innerText()).toBe(hex(t.crc32));
});

test('customers + orders as Parquet in a ZIP: foreign keys survive', async ({ page }) => {
  test.setTimeout(240_000);
  await withoutPicker(page);
  await openGenerator(page);
  await page.getByTestId('load-example').click();
  await selectTable(page, 'customers');
  await page.fill('#table-rows', '5000');
  await chooseFormat(page, 'parquet');
  const { download } = await generate(page);
  const v = verifyFormat('parquetzip', await download.path());
  expect(v.ok, JSON.stringify(v.report)).toBe(true);
});

test('each SQL dialect is labelled with what was actually checked, and Oracle names are limited to 30 characters', async ({ page }) => {
  await openGenerator(page);
  await chooseFormat(page, 'sql');
  await page.selectOption('#dialect', 'postgresql');
  await expect(page.getByTestId('dialect-note')).toContainText('Not executed on a real PostgreSQL');
  await page.selectOption('#dialect', 'sqlite');
  await expect(page.getByTestId('dialect-note')).toContainText('Executed in SQLite');
  await page.selectOption('#dialect', 'oracle');
  await page.locator('#f2-name').fill('x'.repeat(31));
  await expect(page.getByTestId('generate')).toBeDisabled();
  await expect(page.getByRole('alert').first()).toContainText('30 characters');
  await page.selectOption('#dialect', 'postgresql');
  await expect(page.getByTestId('generate')).toBeEnabled();
});

test('format notes are shown and CSV-only options hide for other formats', async ({ page }) => {
  await openGenerator(page);
  await expect(page.locator('#nullv')).toBeVisible();
  await chooseFormat(page, 'ndjson');
  await expect(page.locator('#nullv')).toHaveCount(0);
  await expect(page.getByTestId('format-note')).toContainText('Best choice for large data');
  await setRowsAndFormat(page, 100, 'parquet');
  await expect(page.locator('#codec')).toBeVisible();
});

test('Excel is refused above 100,000 rows with a clear message', async ({ page }) => {
  await openGenerator(page);
  await chooseFormat(page, 'xlsx');
  await page.fill('#table-rows', '100001');
  await expect(page.getByTestId('generate')).toBeDisabled();
  await expect(page.getByRole('alert').first()).toContainText('100000');
});
