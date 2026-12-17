import { describe, expect, it } from 'vitest';
import { validateSpec, LIMITS, type TSpec } from '../../src/lib/schema';
import { DEFAULT_FIELDS, makeField } from '../../src/lib/field-meta';
import { chooseSink } from '../../src/lib/sink-choice';

const spec = (over: Record<string, unknown> = {}, fields: unknown[] = DEFAULT_FIELDS) => ({
  version: 1, seed: 1, rows: 100, format: 'csv', csv: { nullValue: '', formulaGuard: true }, table: { name: 'customers', fields }, ...over,
});
const errs = (input: unknown) => { const r = validateSpec(input); return r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`); };

describe('spec validation', () => {
  it('accepts the default schema', () => { expect(validateSpec(spec()).ok).toBe(true); });
  it('rejects unknown keys (strict)', () => { expect(validateSpec(spec({ extra: 1 })).ok).toBe(false); });
  it('rejects bad names and duplicates (case-insensitive)', () => {
    expect(errs(spec({}, [makeField('city', 1, '1abc')])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [makeField('city', 1, 'a b')])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [makeField('city', 1, 'A'), makeField('city', 2, 'a')])).join()).toMatch(/Duplicate field name/);
    expect(errs(spec({}, [makeField('city', 1, 'a'), makeField('city', 1, 'b')])).join()).toMatch(/Duplicate field id/);
  });
  it('enforces row, field, seed limits', () => {
    expect(errs(spec({ rows: 0 })).length).toBeGreaterThan(0);
    expect(errs(spec({ rows: LIMITS.maxRows + 1 })).length).toBeGreaterThan(0);
    expect(errs(spec({ seed: -1 })).length).toBeGreaterThan(0);
    expect(errs(spec({ seed: LIMITS.maxSeed + 1 })).length).toBeGreaterThan(0);
    const many = Array.from({ length: LIMITS.maxFields + 1 }, (_, i) => makeField('city', i + 1, `c${i}`));
    expect(errs(spec({}, many)).length).toBeGreaterThan(0);
    expect(errs(spec({ rows: 1.5 })).length).toBeGreaterThan(0);
  });
  it('rejects estimated output above the limit', () => {
    const wide = Array.from({ length: 50 }, (_, i) => makeField('uuid', i + 1, `u${i}`));
    expect(errs(spec({ rows: LIMITS.maxRows }, wide)).join()).toMatch(/exceeds/);
  });
  it('validates integer ranges and unique feasibility', () => {
    const f = (o: object) => ({ ...makeField('integer', 1, 'n'), ...o });
    expect(errs(spec({}, [f({ min: 5, max: 1 })])).join()).toMatch(/Min must not exceed max/);
    expect(errs(spec({ rows: 100 }, [f({ min: 1, max: 50, unique: true })])).join()).toMatch(/Unique needs/);
    expect(validateSpec(spec({ rows: 100 }, [f({ min: 1, max: 100, unique: true })])).ok).toBe(true);
    expect(errs(spec({}, [f({ min: 0, max: 1e15 })])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [f({ min: 0.5 })])).length).toBeGreaterThan(0);
  });
  it('validates dates, enums and probabilities', () => {
    const d = (o: object) => ({ ...makeField('date', 1, 'd'), ...o });
    expect(errs(spec({}, [d({ min: '2024-02-30' })])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [d({ min: '2025-01-01', max: '2024-01-01' })])).join()).toMatch(/not be after/);
    const e = (values: string[]) => ({ ...makeField('enum', 1, 'e'), values });
    expect(errs(spec({}, [e(['a', 'a'])])).join()).toMatch(/distinct/);
    expect(errs(spec({}, [e(['a\nb'])])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [e([])])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [{ ...makeField('city', 1, 'c'), nullable: true, nullProbability: 2 }])).length).toBeGreaterThan(0);
    expect(errs(spec({}, [{ ...makeField('city', 1, 'c'), nullable: false, nullProbability: 0.5 }])).join()).toMatch(/Set nullable/);
  });
  it('type-checks as TSpec', () => { const r = validateSpec(spec()); if (r.ok) { const s: TSpec = r.spec; expect(s.table.fields.length).toBe(DEFAULT_FIELDS.length); } });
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
  it('blob cap is applied with a safety margin', () => {
    expect(chooseSink({ ...base, opfsSyncHandle: false, estimatedBytes: 220 * 1048576 }).ok).toBe(false);
    expect(chooseSink({ ...base, opfsSyncHandle: false, estimatedBytes: 100 * 1048576 }).ok).toBe(true);
  });
});
