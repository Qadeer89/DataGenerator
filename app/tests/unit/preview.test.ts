import { describe, expect, it } from 'vitest';
import { entrySuffix, readStoredZip, sampleSpec } from '../../src/lib/preview-sample';
import { pageOf, statusTone } from '../../src/lib/sample-view';
import type { TSpec } from '../../src/lib/schema';
import { ZipWriter } from '../../src/lib/zip';

describe('preview sample', () => {
  it('limits fixed tables to 10 rows and leaves child tables and the input alone', () => {
    const spec = { format: 'parquet', tables: [{ rows: 5000 }, { perParent: { parent: 1 } }, { rows: 3 }] } as unknown as TSpec;
    const small = sampleSpec(spec, 'csv');
    expect(small.format).toBe('csv');
    expect(small.tables.map((t) => t.rows)).toEqual([10, undefined, 3]);
    expect(spec.tables[0]?.rows).toBe(5000);
  });
  it('reads what the ZIP writer wrote', async () => {
    const parts: number[] = [];
    const zip = new ZipWriter((b) => { parts.push(...b); });
    for (const [name, body] of [['01_customers.sql', 'abc'], ['02_orders.sql', 'defg']] as const) {
      const data = new TextEncoder().encode(body);
      await zip.startEntry(name);
      await zip.write(data);
      await zip.endEntry(0, data.length);
    }
    await zip.finish();
    const entries = readStoredZip(new Uint8Array(parts));
    expect(entries.map((e) => [e.name, new TextDecoder().decode(e.data)])).toEqual([['01_customers.sql', 'abc'], ['02_orders.sql', 'defg']]);
    expect(entries.find((e) => e.name.endsWith(entrySuffix('orders', 'sql')))?.name).toBe('02_orders.sql');
  });
});

describe('home sample paging', () => {
  const rows = Array.from({ length: 25 }, (_, i) => i);
  it('pages 25 rows by 5 and clamps', () => {
    expect(pageOf(rows, 0).label).toBe('1–5 of 25 sample rows');
    expect(pageOf(rows, 99)).toMatchObject({ page: 4, pages: 5, items: [20, 21, 22, 23, 24] });
    expect(pageOf(rows, -1).page).toBe(0);
  });
  it('knows the status words', () => {
    expect([statusTone('Active'), statusTone('Inactive'), statusTone('refunded'), statusTone('x')]).toEqual(['ok', 'off', 'warn', null]);
  });
});
