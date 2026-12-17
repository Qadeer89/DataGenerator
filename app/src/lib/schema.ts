import { z } from 'zod';
import limits from './limits.json';

// Our CSP forbids eval. Without this, zod probes `new Function` and strict CSPs report that probe as a violation.
z.config({ jitless: true });

export const LIMITS = limits;

export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Printable text only: no control characters (they would need escaping in every export format).
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const FIELD_TYPES = [
  'sequence', 'integer', 'float', 'boolean', 'date', 'uuid', 'enum',
  'first_name', 'last_name', 'full_name', 'email', 'phone',
  'street_address', 'city', 'country', 'postal_code',
] as const;
export type TFieldType = (typeof FIELD_TYPES)[number];

const isRealDate = (s: string) => {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const safeInt = z.number().int().min(-limits.maxAbsInteger).max(limits.maxAbsInteger);

const base = {
  id: z.number().int().min(1).max(limits.maxFieldId),
  name: z.string().min(1).max(limits.maxNameLength).regex(NAME_RE, 'Use letters, digits and underscore; start with a letter or underscore'),
  nullable: z.boolean().default(false),
  nullProbability: z.number().min(0).max(1).default(0),
  guard: z.enum(['default', 'off']).default('default'),
};

const f = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.object({ ...base, type: z.literal(type), ...shape }).strict();

export const FieldSchema = z.discriminatedUnion('type', [
  f('sequence', { start: safeInt.default(1), step: safeInt.default(1) }),
  f('integer', { min: safeInt.default(0), max: safeInt.default(1000), unique: z.boolean().default(false) }),
  f('float', { min: z.number().min(-limits.maxAbsInteger).max(limits.maxAbsInteger).default(0), max: z.number().min(-limits.maxAbsInteger).max(limits.maxAbsInteger).default(1000), decimals: z.number().int().min(0).max(8).default(2) }),
  f('boolean', { trueProbability: z.number().min(0).max(1).default(0.5) }),
  f('date', { min: z.string().refine(isRealDate, 'Use a real date as YYYY-MM-DD').default('2000-01-01'), max: z.string().refine(isRealDate, 'Use a real date as YYYY-MM-DD').default('2024-12-31') }),
  f('uuid', {}),
  f('enum', { values: z.array(z.string().min(1).max(limits.maxEnumValueLength).refine((s) => !CONTROL_RE.test(s), 'No control characters')).min(1).max(limits.maxEnumValues) }),
  f('first_name', {}),
  f('last_name', {}),
  f('full_name', {}),
  f('email', { unique: z.boolean().default(false) }),
  f('phone', { phoneFormat: z.enum(['national', 'international', 'digits']).default('national') }),
  f('street_address', {}),
  f('city', {}),
  f('country', {}),
  f('postal_code', {}),
]);
export type TField = z.infer<typeof FieldSchema>;

export const CsvOptionsSchema = z.object({
  nullValue: z.enum(['', 'NULL', '\\N']).default(''),
  formulaGuard: z.boolean().default(true),
}).strict();

export const SpecSchema = z.object({
  version: z.literal(1),
  seed: z.number().int().min(0).max(limits.maxSeed),
  rows: z.number().int().min(1).max(limits.maxRows),
  format: z.enum(['csv', 'json']),
  csv: CsvOptionsSchema.default({ nullValue: '', formulaGuard: true }),
  table: z.object({
    name: z.string().min(1).max(limits.maxNameLength).regex(NAME_RE),
    fields: z.array(FieldSchema).min(1).max(limits.maxFields),
  }).strict(),
}).strict().superRefine((spec, ctx) => {
  const names = new Set<string>();
  const ids = new Set<number>();
  spec.table.fields.forEach((fl, i) => {
    const lower = fl.name.toLowerCase();
    if (names.has(lower)) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'name'], message: `Duplicate field name "${fl.name}" (names are case-insensitive)` });
    names.add(lower);
    if (ids.has(fl.id)) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'id'], message: 'Duplicate field id' });
    ids.add(fl.id);
    if (fl.nullable === false && fl.nullProbability > 0) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'nullProbability'], message: 'Set nullable to use a null probability' });
    if (fl.type === 'integer') {
      if (fl.min > fl.max) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'min'], message: 'Min must not exceed max' });
      const span = fl.max - fl.min + 1;
      if (fl.unique && span < spec.rows) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'unique'], message: `Unique needs a range of at least ${spec.rows} values (this range has ${span})` });
      if (fl.unique && span > limits.maxUniqueIntegerSpan) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'unique'], message: 'Unique range is too large' });
    }
    if (fl.type === 'float' && fl.min > fl.max) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'min'], message: 'Min must not exceed max' });
    if (fl.type === 'date' && fl.min > fl.max) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'min'], message: 'Min date must not be after max date' });
    if (fl.type === 'enum' && new Set(fl.values).size !== fl.values.length) ctx.addIssue({ code: 'custom', path: ['table', 'fields', i, 'values'], message: 'Allowed values must be distinct' });
  });
});
export type TSpec = z.infer<typeof SpecSchema>;

/** Rough output size estimate in bytes, used for preflight checks only (never shown as exact). */
export function estimateRowBytes(fields: readonly TField[], format: 'csv' | 'json'): number {
  const typical: Record<TFieldType, number> = {
    sequence: 7, integer: 6, float: 9, boolean: 5, date: 10, uuid: 36, enum: 10, first_name: 6, last_name: 7, full_name: 13,
    email: 28, phone: 14, street_address: 22, city: 8, country: 12, postal_code: 5,
  };
  let total = 1;
  for (const fl of fields) {
    const v = fl.type === 'enum' ? Math.max(...fl.values.map((x) => x.length), 1) : typical[fl.type];
    total += v + 1 + (format === 'json' ? fl.name.length + 6 : 0);
  }
  return Math.ceil(total * 1.25) + (format === 'json' ? 4 : 0);
}
export const estimateOutputBytes = (spec: Pick<TSpec, 'rows' | 'format'> & { table: { fields: readonly TField[] } }) =>
  spec.rows * estimateRowBytes(spec.table.fields, spec.format);

export function validateSpec(input: unknown): { ok: true; spec: TSpec; estimatedBytes: number } | { ok: false; errors: { path: string; message: string }[] } {
  const r = SpecSchema.safeParse(input);
  if (!r.success) return { ok: false, errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  const estimatedBytes = estimateOutputBytes(r.data);
  if (estimatedBytes > limits.maxEstimatedOutputBytes) {
    return { ok: false, errors: [{ path: 'rows', message: `Estimated output (${Math.round(estimatedBytes / 1048576)} MB) exceeds the ${Math.round(limits.maxEstimatedOutputBytes / 1048576)} MB limit. Reduce rows or fields.` }] };
  }
  return { ok: true, spec: r.data, estimatedBytes };
}
