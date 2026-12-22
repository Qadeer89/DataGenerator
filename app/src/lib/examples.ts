import { makeField } from './field-meta';
import type { TFormatId } from './formats';
import type { TField, TSpec, TTable } from './schema';

const f = (type: Parameters<typeof makeField>[0], id: number, name: string, patch: Record<string, unknown> = {}) => ({ ...makeField(type, id, name), ...patch }) as TField;

/** Customers with orders (1 to 9 per customer): the reference example for relational output. */
export function shopExample(customers = 1000): { seed: number; tables: TTable[] } {
  return {
    seed: 20240601,
    tables: [
      { id: 1, name: 'customers', rows: customers, fields: [
        f('sequence', 1, 'id'), f('full_name', 2, 'name'), f('email', 3, 'email', { unique: true, nameFrom: { full: 2 } }), f('country', 4, 'country'),
        f('date', 5, 'signup_date', { min: '2020-01-01', max: '2022-12-31' }), f('boolean', 6, 'is_vip', { trueProbability: 0.1 }),
      ] },
      { id: 2, name: 'orders', perParent: { parent: 1, via: 12, count: { mode: 'range', min: 1, max: 9 } }, fields: [
        f('pattern', 11, 'order_id', { pattern: 'ORD-{n:7}', unique: true }),
        f('reference', 12, 'customer_id', { table: 1, field: 1 }),
        f('lookup', 13, 'customer_email', { via: 12, field: 3 }),
        f('lookup', 14, 'customer_signup', { via: 12, field: 5 }),
        f('date', 15, 'ordered_on', { min: '2020-01-01', max: '2024-12-31', after: { field: 14, maxGapDays: 400 } }),
        f('enum', 16, 'status', { values: ['paid', 'shipped', 'refunded'], weights: [8, 4, 1] }),
        f('float', 17, 'total', { min: 5, max: 500, decimals: 2, distribution: 'skew_low', skew: 2 }),
      ] },
    ],
  };
}

export const toSpec = (seed: number, format: TFormatId, tables: TTable[]): object => ({ version: 2, seed, format, sql: { dialect: 'sqlite', batchSize: 500, dropTables: false }, parquet: { compression: 'snappy' }, csv: { nullValue: '', formulaGuard: true }, tables }) satisfies Partial<TSpec>;
