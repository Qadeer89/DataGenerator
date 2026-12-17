const V1_TOP = new Set(['version', 'seed', 'rows', 'format', 'csv', 'table']);
const V1_TABLE = new Set(['name', 'fields']);

/**
 * Spec v1 (single table) to v2 (multi table). The engine keeps the same random streams for table id 1, so output is byte-identical.
 * Unknown keys are carried over on purpose, so the strict v2 schema still rejects them.
 */
export function migrateSpec(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const o = input as Record<string, unknown>;
  if (o.version !== 1) return input;
  const t = (typeof o.table === 'object' && o.table !== null ? o.table : {}) as Record<string, unknown>;
  const fields = Array.isArray(t.fields) ? (t.fields as Record<string, unknown>[]).map((f) => ({ rules: [], ...f })) : t.fields;
  const extraTop = Object.fromEntries(Object.entries(o).filter(([k]) => !V1_TOP.has(k)));
  const extraTable = Object.fromEntries(Object.entries(t).filter(([k]) => !V1_TABLE.has(k)));
  return {
    ...extraTop,
    version: 2,
    seed: o.seed,
    format: o.format,
    csv: o.csv,
    tables: [{ ...extraTable, id: 1, name: t.name, rows: o.rows, fields }],
  };
}
