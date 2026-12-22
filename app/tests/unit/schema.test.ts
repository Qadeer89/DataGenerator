import { describe, expect, it } from 'vitest';
import { validateSpec, LIMITS, type TSpec, type TField, type TTable } from '../../src/lib/schema';
import { DEFAULT_FIELDS, makeField } from '../../src/lib/field-meta';
import { chooseSink } from '../../src/lib/sink-choice';
import { parsePattern } from '../../src/lib/pattern';
import vectors from '../pattern-vectors.json';
import { migrateSpec } from '../../src/lib/migrate';
import { exportSchema, importSchema } from '../../src/lib/schema-file';
import { shopExample, toSpec } from '../../src/lib/examples';
import { prune } from '../../src/lib/table-ops';
import { ZipWriter } from '../../src/lib/zip';
import { outputFile } from '../../src/lib/output';

const one = (over: Record<string, unknown> = {}, fields: unknown[] = DEFAULT_FIELDS, rows = 100) => ({
  version: 2, seed: 1, format: 'csv', csv: { nullValue: '', formulaGuard: true }, tables: [{ id: 1, name: 'customers', rows, fields }], ...over,
});
const errs = (input: unknown) => { const r = validateSpec(input); return r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`); };
const mk = (type: Parameters<typeof makeField>[0], id: number, name: string, patch: object = {}) => ({ ...makeField(type, id, name), ...patch }) as TField;

describe('single table validation', () => {
  it('accepts the default schema', () => { expect(validateSpec(one()).ok).toBe(true); });
  it('rejects unknown keys (strict)', () => { expect(validateSpec(one({ extra: 1 })).ok).toBe(false); });
  it('rejects bad names and duplicates (case-insensitive)', () => {
    expect(errs(one({}, [makeField('city', 1, '1abc')])).length).toBeGreaterThan(0);
    expect(errs(one({}, [makeField('city', 1, 'a b')])).length).toBeGreaterThan(0);
    expect(errs(one({}, [makeField('city', 1, 'A'), makeField('city', 2, 'a')])).join()).toMatch(/Duplicate field name/);
    expect(errs(one({}, [makeField('city', 1, 'a'), makeField('city', 1, 'b')])).join()).toMatch(/Duplicate field id/);
  });
  it('enforces row, field, seed limits', () => {
    expect(errs(one({}, DEFAULT_FIELDS, 0)).length).toBeGreaterThan(0);
    expect(errs(one({}, DEFAULT_FIELDS, LIMITS.maxRows + 1)).length).toBeGreaterThan(0);
    expect(errs(one({ seed: -1 })).length).toBeGreaterThan(0);
    expect(errs(one({ seed: LIMITS.maxSeed + 1 })).length).toBeGreaterThan(0);
    expect(errs(one({}, Array.from({ length: LIMITS.maxFields + 1 }, (_, i) => makeField('city', i + 1, `c${i}`)))).length).toBeGreaterThan(0);
    expect(errs(one({}, DEFAULT_FIELDS, 1.5)).length).toBeGreaterThan(0);
  });
  it('rejects estimated output above the limit', () => {
    const wide = Array.from({ length: 50 }, (_, i) => makeField('uuid', i + 1, `u${i}`));
    expect(errs(one({}, wide, LIMITS.maxRows)).join()).toMatch(/exceeds/);
  });
  it('validates integer ranges and unique feasibility', () => {
    expect(errs(one({}, [mk('integer', 1, 'n', { min: 5, max: 1 })])).join()).toMatch(/Maximum must be at least/);
    expect(errs(one({}, [mk('integer', 1, 'n', { min: 1, max: 50, unique: true })])).join()).toMatch(/unique rows/);
    expect(validateSpec(one({}, [mk('integer', 1, 'n', { min: 1, max: 100, unique: true })])).ok).toBe(true);
    expect(errs(one({}, [mk('integer', 1, 'n', { min: 0, max: 1e15 })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('integer', 1, 'n', { min: 0.5 })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('integer', 1, 'n', { min: 1, max: 100, unique: true, distribution: 'bell' })], 10)).join()).toMatch(/uniform/);
  });
  it('validates dates, enums and probabilities', () => {
    expect(errs(one({}, [mk('date', 1, 'd', { min: '2024-02-30' })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('date', 1, 'd', { min: '2025-01-01', max: '2024-01-01' })])).join()).toMatch(/not be before/);
    expect(errs(one({}, [mk('datetime', 1, 'd', { min: '2024-01-01T25:00:00' })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('enum', 1, 'e', { values: ['a', 'a'] })])).join()).toMatch(/different/);
    expect(errs(one({}, [mk('enum', 1, 'e', { values: ['a\nb'] })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('enum', 1, 'e', { values: [] })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('enum', 1, 'e', { values: ['a', 'b'], weights: [1] })])).join()).toMatch(/one weight per value/);
    expect(errs(one({}, [mk('enum', 1, 'e', { values: ['a', 'b'], weights: [0, 0] })])).length).toBeGreaterThan(0);
    expect(errs(one({}, [mk('city', 1, 'c', { nullable: true, nullProbability: 2 })])).length).toBeGreaterThan(0);
  });
  it('validates patterns', () => {
    expect(validateSpec(one({}, [mk('pattern', 1, 'p', { pattern: 'ORD-{n:6}', unique: true })])).ok).toBe(true);
    expect(errs(one({}, [mk('pattern', 1, 'p', { pattern: '{d:4}', unique: true })])).join()).toMatch(/must contain \{n\}/);
    expect(errs(one({}, [mk('pattern', 1, 'p', { pattern: '{q}' })])).join()).toMatch(/Unknown pattern token/);
  });
  it('type-checks as TSpec', () => { const r = validateSpec(one()); if (r.ok) { const s: TSpec = r.spec; expect(s.tables[0]?.fields.length).toBe(DEFAULT_FIELDS.length); } });
});

describe('pattern grammar (shared vectors with the Python engine)', () => {
  it('accepts valid patterns and reports {n}', () => {
    for (const c of vectors.valid) { const r = parsePattern(c.p); expect(r.ok, c.p).toBe(true); if (r.ok) expect(r.hasRowNumber, c.p).toBe(c.num); }
  });
  it('rejects invalid patterns', () => { for (const p of vectors.invalid) expect(parsePattern(p).ok, JSON.stringify(p)).toBe(false); });
});

describe('relationships', () => {
  const shop = () => toSpec(1, 'csv', shopExample(500).tables);
  it('accepts the shop example and estimates child rows', () => {
    const r = validateSpec(shop());
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.estimatedRows.get(1)).toBe(500); expect(r.estimatedRows.get(2)).toBe(2500); }
  });
  const mutate = (fn: (t: TTable[]) => void) => { const t = structuredClone(shopExample(500).tables); fn(t); return validateSpec(toSpec(1, 'csv', t)); };
  it('rejects cycles, self references and bad targets', () => {
    expect(mutate((t) => { (t[0] as TTable).fields.push(mk('reference', 50, 'order_ref', { table: 2, field: 11 })); }).ok).toBe(false);
    expect(mutate((t) => { (t[1] as TTable).fields[1] = mk('reference', 12, 'customer_id', { table: 2, field: 11 }); }).ok).toBe(false);
    expect(mutate((t) => { (t[1] as TTable).fields[1] = mk('reference', 12, 'customer_id', { table: 1, field: 2 }); }).ok).toBe(false); // name is not a key
    expect(mutate((t) => { (t[1] as TTable).fields[1] = mk('reference', 12, 'customer_id', { table: 9, field: 1 }); }).ok).toBe(false);
  });
  it('rejects a nullable key as a target', () => {
    expect(mutate((t) => { Object.assign((t[0] as TTable).fields[0] as TField, { nullable: true, nullProbability: 0.1 }); }).ok).toBe(false);
  });
  it('requires lookups and date links to point at earlier fields', () => {
    expect(mutate((t) => { const f = (t[1] as TTable).fields; f.unshift(f.splice(2, 1)[0] as TField); }).ok).toBe(false); // lookup before its reference
  });
  it('rejects rows together with perParent, and missing rows', () => {
    expect(mutate((t) => { (t[1] as TTable).rows = 10; }).ok).toBe(false);
    expect(mutate((t) => { delete (t[0] as { rows?: number }).rows; }).ok).toBe(false);
  });
  it('limits derived rows', () => {
    expect(mutate((t) => { (t[0] as TTable).rows = 900_000; }).ok).toBe(false);
  });
  it('validates rules', () => {
    const ok = mutate((t) => { (t[1] as TTable).fields[6] = mk('float', 17, 'total', { rules: [{ when: { field: 16, op: 'eq', value: 'refunded' }, then: { action: 'set_value', value: 0 } }] }); });
    expect(ok.ok).toBe(true);
    const bad = mutate((t) => { (t[1] as TTable).fields[6] = mk('float', 17, 'total', { rules: [{ when: { field: 16, op: 'eq', value: 5 }, then: { action: 'set_value', value: 0 } }] }); });
    expect(bad.ok).toBe(false);
    const key = mutate((t) => { (t[0] as TTable).fields[0] = mk('sequence', 1, 'id', { rules: [{ when: { field: 2, op: 'is_null' }, then: { action: 'set_null' } }] }); });
    expect(key.ok).toBe(false);
  });
  it('prune removes dependants', () => {
    const t = shopExample(10).tables;
    const noCustomers = prune(t, { tableId: 1 });
    expect(noCustomers.length).toBe(1);
    const orders = noCustomers[0] as TTable;
    expect(orders.perParent).toBeUndefined();
    expect(orders.rows).toBe(1000);
    expect(orders.fields.map((f) => f.name)).toEqual(['order_id', 'ordered_on', 'status', 'total']);
    const noEmail = prune(t, { field: { tableId: 1, fieldId: 3 } });
    expect((noEmail[1] as TTable).fields.some((f) => f.name === 'customer_email')).toBe(false);
  });
});

describe('email and username built from names (nameFrom)', () => {
  const people = (email: object, extra: TField[] = []) => one({}, [mk('sequence', 1, 'id'), mk('first_name', 2, 'first'), mk('last_name', 3, 'last'), mk('full_name', 4, 'name'), ...extra, mk('email', 9, 'email', email)]);
  it('the default schema and the shop example link the email to the name', () => {
    expect(DEFAULT_FIELDS.find((f) => f.type === 'email')).toMatchObject({ nameFrom: { first: 2, last: 3 } });
    expect(shopExample(10).tables[0]?.fields.find((f) => f.type === 'email')).toMatchObject({ nameFrom: { full: 2 } });
  });
  it('accepts first and last, or a full name; null and a missing key mean random', () => {
    expect(validateSpec(people({ nameFrom: { first: 2, last: 3 } })).ok).toBe(true);
    expect(validateSpec(people({ nameFrom: { full: 4 } })).ok).toBe(true);
    expect(validateSpec(people({ nameFrom: null })).ok).toBe(true);
    const old = one({}, [{ ...makeField('email', 1, 'email'), nameFrom: undefined }]);
    expect(validateSpec(old).ok).toBe(true);
  });
  it('refuses a wrong type, a missing field, a later field and mixed shapes', () => {
    expect(errs(people({ nameFrom: { first: 3, last: 2 } })).join()).toMatch(/first name field/);
    expect(errs(people({ nameFrom: { full: 2 } })).join()).toMatch(/full name field/);
    expect(errs(people({ nameFrom: { full: 99 } })).join()).toMatch(/full name field/);
    expect(errs(one({}, [mk('email', 1, 'email', { nameFrom: { full: 2 } }), mk('full_name', 2, 'name')])).join()).toMatch(/listed before/);
    expect(validateSpec(people({ nameFrom: { first: 2, last: 3, full: 4 } })).ok).toBe(false);
  });
  it('deleting a name field unlinks the email instead of deleting it', () => {
    const t = [{ id: 1, name: 'customers', rows: 10, fields: DEFAULT_FIELDS }] as TTable[];
    const out = prune(t, { field: { tableId: 1, fieldId: 2 } })[0] as TTable;
    expect(out.fields.find((f) => f.type === 'email')).toMatchObject({ nameFrom: null });
    expect(prune(t, { field: { tableId: 1, fieldId: 5 } })[0]?.fields.find((f) => f.type === 'email')).toMatchObject({ nameFrom: { first: 2, last: 3 } });
  });
});

describe('migration and schema files', () => {
  const v1 = { version: 1, seed: 5, rows: 50, format: 'json', csv: { nullValue: '', formulaGuard: true }, table: { name: 'people', fields: DEFAULT_FIELDS.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'rules'))) } };
  it('migrates v1 to v2 with table id 1', () => {
    const r = validateSpec(migrateSpec(v1));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.spec.tables[0]).toMatchObject({ id: 1, name: 'people', rows: 50 }); expect(r.spec.seed).toBe(5); }
  });
  it('round-trips a saved schema', () => {
    const r = validateSpec(toSpec(7, 'csv', shopExample(100).tables));
    if (!r.ok) throw new Error('example invalid');
    const text = exportSchema(r.spec, '2.0.0', 'stream');
    const back = importSchema(text, '2.0.0', 'stream');
    expect(back.ok).toBe(true);
    if (back.ok) { expect(back.spec).toEqual(r.spec); expect(back.note).toBeNull(); }
    const other = importSchema(text, '9.9.9', 'stream');
    expect(other.ok && other.note).toMatch(/engine 2\.0\.0/);
  });
  it('accepts a v1 file and a bare spec', () => {
    expect(importSchema(JSON.stringify(v1), 'x', 'y').ok).toBe(true);
    const r = validateSpec(toSpec(1, 'csv', shopExample(10).tables));
    if (r.ok) expect(importSchema(JSON.stringify(r.spec), 'x', 'y').ok).toBe(true);
  });
  it('rejects hostile or broken files', () => {
    expect(importSchema('not json', 'x', 'y').ok).toBe(false);
    expect(importSchema('[]', 'x', 'y').ok).toBe(false);
    expect(importSchema('null', 'x', 'y').ok).toBe(false);
    expect(importSchema(JSON.stringify({ format: 'tdg-schema', schemaVersion: 99, spec: {} }), 'x', 'y').ok).toBe(false);
    expect(importSchema(JSON.stringify({ ...v1, __proto__: { polluted: 1 }, extra: 1 }), 'x', 'y').ok).toBe(false);
    expect(importSchema('x'.repeat(LIMITS.maxSchemaFileBytes + 1), 'x', 'y').ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('zip writer and output naming', () => {
  it('writes a structurally valid archive', async () => {
    const parts: Uint8Array[] = [];
    const z = new ZipWriter((b) => { parts.push(b.slice()); });
    await z.startEntry('a.csv'); await z.write(new TextEncoder().encode('hello')); await z.endEntry(0x3610a686, 5);
    await z.startEntry('b.csv'); await z.endEntry(0, 0);
    await z.finish();
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
    const dv = new DataView(all.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    const eocd = all.length - 22;
    expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocd + 10, true)).toBe(2);
    const cd = dv.getUint32(eocd + 16, true);
    expect(dv.getUint32(cd, true)).toBe(0x02014b50);
    expect(dv.getUint32(cd + 16, true)).toBe(0x3610a686);
    expect(dv.getUint32(cd + 20, true)).toBe(5);
  });
  it('names the output file', () => {
    const one1 = validateSpec(one());
    const multi = validateSpec(toSpec(1, 'json', shopExample(10).tables));
    if (!one1.ok || !multi.ok) throw new Error('invalid');
    expect(outputFile(one1.spec)).toMatchObject({ fileName: 'customers.csv', zip: false });
    expect(outputFile(multi.spec)).toMatchObject({ fileName: 'test-data-json.zip', zip: true });
  });
});

describe('sink choice', () => {
  const base = { hasFilePicker: false, opfsSyncHandle: true, quotaBytes: 10240 * 1048576, usageBytes: 0, estimatedBytes: 50 * 1048576 };
  it('prefers the file picker', () => { expect(chooseSink({ ...base, hasFilePicker: true })).toMatchObject({ ok: true, kind: 'fsa' }); });
  it('uses OPFS when quota is enough', () => { expect(chooseSink(base)).toMatchObject({ ok: true, kind: 'opfs' }); });
  it('falls back to memory when OPFS has too little space and output is small', () => {
    expect(chooseSink({ ...base, quotaBytes: 60 * 1048576 })).toMatchObject({ ok: true, kind: 'blob' });
  });
  it('refuses when nothing can hold a big output', () => {
    const r = chooseSink({ ...base, opfsSyncHandle: false, estimatedBytes: 500 * 1048576 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/256 MB/);
  });
  it('warns about small quotas', () => {
    const r = chooseSink({ ...base, quotaBytes: 1024 * 1048576 });
    expect(r.ok && r.notes.join()).toMatch(/quota/);
  });
  it('memory preference respects the cap', () => {
    expect(chooseSink({ ...base, preference: 'memory', estimatedBytes: 220 * 1048576 }).ok).toBe(false);
    expect(chooseSink({ ...base, preference: 'memory' })).toMatchObject({ ok: true, kind: 'blob' });
  });
});

describe('formats', () => {
  const withFmt = (format: string, extra: Record<string, unknown> = {}) => one({ format, ...extra });
  it('accepts every format and defaults the options', () => {
    for (const f of ['csv', 'tsv', 'json', 'ndjson', 'xml', 'sql', 'parquet']) expect(validateSpec(withFmt(f)).ok, f).toBe(true);
    const r = validateSpec(withFmt('sql'));
    if (r.ok) expect(r.spec.sql).toEqual({ dialect: 'postgresql', batchSize: 500, dropTables: false });
    expect(validateSpec(withFmt('yaml')).ok).toBe(false);
  });
  it('validates sql and parquet options', () => {
    expect(validateSpec(withFmt('sql', { sql: { dialect: 'db2', batchSize: 5, dropTables: false } })).ok).toBe(false);
    expect(validateSpec(withFmt('sql', { sql: { dialect: 'mysql', batchSize: 1001, dropTables: false } })).ok).toBe(false);
    expect(validateSpec(withFmt('parquet', { parquet: { compression: 'lz4' } })).ok).toBe(false);
  });
  it('enforces identifier length of the chosen dialect', () => {
    const long = [makeField('city', 1, 'a'.repeat(31))];
    expect(validateSpec(one({ format: 'sql', sql: { dialect: 'oracle', batchSize: 10, dropTables: false } }, long)).ok).toBe(false);
    expect(validateSpec(one({ format: 'sql', sql: { dialect: 'postgresql', batchSize: 10, dropTables: false } }, long)).ok).toBe(true);
  });
  it('names output files by format', () => {
    const one1 = validateSpec(withFmt('parquet'));
    const multi = validateSpec(toSpec(1, 'sql', shopExample(10).tables));
    if (!one1.ok || !multi.ok) throw new Error('invalid');
    expect(outputFile(one1.spec).fileName).toBe('customers.parquet');
    expect(outputFile(multi.spec)).toMatchObject({ fileName: 'test-data-sql.zip', zip: true });
  });
});
