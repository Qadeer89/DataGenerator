import { z } from 'zod';
import limits from './limits.json' with { type: 'json' };
import { isRealDate, isRealDatetime } from './dates';
import { DIALECTS, FORMAT_IDS, PARQUET_CODECS, type TFormatId } from './formats';
import { checkSpec, estimateRows } from './schema-checks';

export { isRealDate, isRealDatetime };

// Our CSP forbids eval. Without this, zod probes `new Function` and strict CSPs report that probe as a violation.
z.config({ jitless: true });

export const LIMITS = limits;

export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Printable text only: no control characters (they would need escaping in every export format).
export const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export const FIELD_TYPES = [
  'sequence', 'integer', 'float', 'boolean', 'date', 'datetime', 'uuid', 'enum',
  'first_name', 'last_name', 'full_name', 'email', 'username', 'phone', 'company', 'job_title',
  'street_address', 'city', 'country', 'postal_code', 'url', 'ipv4', 'sentence', 'pattern',
  'reference', 'lookup',
] as const;
export type TFieldType = (typeof FIELD_TYPES)[number];


const safeInt = z.number().int().min(-limits.maxAbsInteger).max(limits.maxAbsInteger);
const bigNum = z.number().min(-limits.maxAbsInteger).max(limits.maxAbsInteger);
const fieldId = z.number().int().min(1).max(limits.maxFieldId);
const tableId = z.number().int().min(1).max(limits.maxTableId);
const dist = z.enum(['uniform', 'bell', 'skew_low', 'skew_high']).default('uniform');
const skew = z.number().int().min(2).max(6).default(2);
const dateStr = z.string().refine(isRealDate, 'Use a real date as YYYY-MM-DD');
const datetimeStr = z.string().refine(isRealDatetime, 'Use a real date and time as YYYY-MM-DDTHH:MM:SS');

// Names become object keys in JSON output and in tools that read it; these three are unsafe there.
const FORBIDDEN_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const nameStr = z.string().min(1).max(limits.maxNameLength).regex(NAME_RE, 'Use letters, digits and underscore; start with a letter or underscore')
  .refine((s) => !FORBIDDEN_NAMES.has(s.toLowerCase()), 'This name is reserved');

export const RULE_OPS = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'in', 'is_null', 'not_null'] as const;
const scalar = z.union([z.string().max(limits.maxEnumValueLength).refine((s) => !CONTROL_RE.test(s), 'No control characters'), z.number(), z.boolean()]);
export const RuleSchema = z.object({
  when: z.object({ field: fieldId, op: z.enum(RULE_OPS), value: z.union([scalar, z.array(scalar).max(limits.maxRuleListValues)]).optional() }).strict(),
  then: z.object({ action: z.enum(['set_value', 'set_null']), value: scalar.optional() }).strict(),
}).strict();
export type TRule = z.infer<typeof RuleSchema>;

const base = {
  id: fieldId,
  name: nameStr,
  nullable: z.boolean().default(false),
  nullProbability: z.number().min(0).max(1).default(0),
  guard: z.enum(['default', 'off']).default('default'),
  rules: z.array(RuleSchema).max(limits.maxRulesPerField).default([]),
};

/** Build an email or username from name fields of the same row. Null keeps the random name. */
const NameFromSchema = z.union([
  z.object({ first: fieldId, last: fieldId }).strict(),
  z.object({ full: fieldId }).strict(),
]).nullable().default(null);

const f = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) => z.object({ ...base, type: z.literal(type), ...shape }).strict();

export const FieldSchema = z.discriminatedUnion('type', [
  f('sequence', { start: safeInt.default(1), step: safeInt.default(1) }),
  f('integer', { min: safeInt.default(0), max: safeInt.default(1000), unique: z.boolean().default(false), distribution: dist, skew }),
  f('float', { min: bigNum.default(0), max: bigNum.default(1000), decimals: z.number().int().min(0).max(8).default(2), distribution: dist, skew }),
  f('boolean', { trueProbability: z.number().min(0).max(1).default(0.5) }),
  f('date', { min: dateStr.default('2000-01-01'), max: dateStr.default('2024-12-31'), after: z.object({ field: fieldId, maxGapDays: z.number().int().min(0).max(36500) }).strict().nullable().default(null) }),
  f('datetime', { min: datetimeStr.default('2020-01-01T00:00:00'), max: datetimeStr.default('2024-12-31T23:59:59') }),
  f('uuid', {}),
  f('enum', { values: z.array(z.string().min(1).max(limits.maxEnumValueLength).refine((s) => !CONTROL_RE.test(s), 'No control characters')).min(1).max(limits.maxEnumValues), weights: z.array(z.number().min(0).max(1e9)).max(limits.maxEnumValues).optional() }),
  f('first_name', {}),
  f('last_name', {}),
  f('full_name', {}),
  f('email', { unique: z.boolean().default(false), nameFrom: NameFromSchema }),
  f('username', { unique: z.boolean().default(false), nameFrom: NameFromSchema }),
  f('phone', { phoneFormat: z.enum(['national', 'international', 'digits']).default('national') }),
  f('company', {}),
  f('job_title', {}),
  f('street_address', {}),
  f('city', {}),
  f('country', {}),
  f('postal_code', {}),
  f('url', {}),
  f('ipv4', {}),
  f('sentence', { minWords: z.number().int().min(1).max(limits.maxSentenceWords).default(4), maxWords: z.number().int().min(1).max(limits.maxSentenceWords).default(10) }),
  f('pattern', { pattern: z.string().min(1).max(300), unique: z.boolean().default(false) }),
  f('reference', { table: tableId, field: fieldId, skew: z.number().int().min(1).max(6).default(1) }),
  f('lookup', { via: fieldId, field: fieldId }),
]);
export type TField = z.infer<typeof FieldSchema>;

export const CountSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed'), n: z.number().int().min(0).max(limits.maxPerParent) }).strict(),
  z.object({ mode: z.literal('range'), min: z.number().int().min(0).max(limits.maxPerParent), max: z.number().int().min(0).max(limits.maxPerParent) }).strict(),
  z.object({ mode: z.literal('weighted'), values: z.array(z.number().int().min(0).max(limits.maxPerParent)).min(1).max(20), weights: z.array(z.number().min(0).max(1e9)).min(1).max(20) }).strict(),
]);
export type TCount = z.infer<typeof CountSchema>;

export const TableSchema = z.object({
  id: tableId,
  name: nameStr,
  rows: z.number().int().min(1).max(limits.maxRows).optional(),
  perParent: z.object({ parent: tableId, via: fieldId, count: CountSchema }).strict().optional(),
  uniquePair: z.tuple([fieldId, fieldId]).optional(),
  fields: z.array(FieldSchema).min(1).max(limits.maxFields),
}).strict();
export type TTable = z.infer<typeof TableSchema>;

export const CsvOptionsSchema = z.object({
  nullValue: z.enum(['', 'NULL', '\\N']).default(''),
  formulaGuard: z.boolean().default(true),
}).strict();

export const SqlOptionsSchema = z.object({
  dialect: z.enum(DIALECTS),
  batchSize: z.number().int().min(1).max(1000),
  dropTables: z.boolean(),
}).strict();
export const ParquetOptionsSchema = z.object({ compression: z.enum(PARQUET_CODECS) }).strict();

export const SpecSchema = z.object({
  version: z.literal(2),
  seed: z.number().int().min(0).max(limits.maxSeed),
  format: z.enum(FORMAT_IDS),
  sql: SqlOptionsSchema.default({ dialect: 'postgresql', batchSize: 500, dropTables: false }),
  parquet: ParquetOptionsSchema.default({ compression: 'snappy' }),
  csv: CsvOptionsSchema.default({ nullValue: '', formulaGuard: true }),
  tables: z.array(TableSchema).min(1).max(limits.maxTables),
}).strict().superRefine((spec, ctx) => checkSpec(spec as TSpec, (path, message) => ctx.addIssue({ code: 'custom', path, message })));
export type TSpec = z.infer<typeof SpecSchema>;

const TYPICAL_BYTES: Record<TFieldType, number> = {
  sequence: 7, integer: 6, float: 9, boolean: 5, date: 10, datetime: 19, uuid: 36, enum: 10, first_name: 6, last_name: 7, full_name: 13,
  email: 28, username: 11, phone: 14, company: 20, job_title: 16, street_address: 22, city: 8, country: 12, postal_code: 5, url: 38, ipv4: 13,
  sentence: 60, pattern: 12, reference: 8, lookup: 12,
};

/** Rough output size of one table in bytes, for preflight checks only (never presented as exact). */
export function estimateRowBytes(fields: readonly TField[], format: TFormatId): number {
  let total = 1;
  for (const fl of fields) {
    let v = TYPICAL_BYTES[fl.type];
    if (fl.type === 'enum') v = Math.max(...fl.values.map((x) => x.length), 1);
    if (fl.type === 'pattern') v = Math.min(60, Math.max(8, fl.pattern.length + 4));
    if (fl.type === 'sentence') v = Math.round(((fl.minWords + fl.maxWords) / 2) * 7);
    const named = ['json', 'ndjson', 'mongodb', 'elasticsearch', 'couchdb', 'dynamodb', 'firebase'].includes(format) ? fl.name.length + 8 : format === 'redis' ? fl.name.length + 12 : format === 'xlsx' ? 40 : format === 'xml' ? fl.name.length * 2 + 9 : format === 'sql' ? 4 : 0;
    total += (format === 'parquet' || format === 'avro' ? Math.ceil(v * 0.6) : v) + 1 + named;
  }
  return Math.ceil(total * 1.25) + (format === 'json' || format === 'xml' ? 4 : 0) + (format === 'sql' ? 8 : 0);
}

export function estimateOutputBytes(spec: TSpec, rowsByTable: ReadonlyMap<number, number> = estimateRows(spec)): number {
  return spec.tables.reduce((a, t) => a + (rowsByTable.get(t.id) ?? 0) * estimateRowBytes(t.fields, spec.format), 0);
}

export type TValidation = { ok: true; spec: TSpec; estimatedBytes: number; estimatedRows: Map<number, number> } | { ok: false; errors: { path: string; message: string }[] };

export function validateSpec(input: unknown): TValidation {
  const r = SpecSchema.safeParse(input);
  if (!r.success) return { ok: false, errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
  const estimatedRows = estimateRows(r.data);
  const estimatedBytes = estimateOutputBytes(r.data, estimatedRows);
  if (estimatedBytes > limits.maxEstimatedOutputBytes) {
    return { ok: false, errors: [{ path: 'tables', message: `Estimated output (${Math.round(estimatedBytes / 1048576)} MB) exceeds the ${Math.round(limits.maxEstimatedOutputBytes / 1048576)} MB limit. Reduce rows or fields.` }] };
  }
  return { ok: true, spec: r.data, estimatedBytes, estimatedRows };
}
