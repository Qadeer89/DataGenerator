import limits from './limits.json' with { type: 'json' };
import { DIALECT_INFO } from './formats';
import { parsePattern } from './pattern';
import type { TField, TSpec, TTable } from './schema';
import { isRealDate, isRealDatetime } from './dates';

type TAdd = (path: (string | number)[], message: string) => void;
export type TKind = 'int' | 'float' | 'bool' | 'date' | 'datetime' | 'text';

/** Key-capable: a value that is unique per row, so other tables may point at it. Mirrors is_key_field in the engine. */
export function isKeyField(f: TField): boolean {
  if (f.type === 'sequence' || f.type === 'uuid') return true;
  if (f.type === 'integer' || f.type === 'email' || f.type === 'username') return f.unique;
  if (f.type === 'pattern') {
    if (!f.unique) return false;
    const p = parsePattern(f.pattern);
    return p.ok && p.hasRowNumber;
  }
  return false;
}

/** Underlying value kind of a field (follows references and lookups). Returns null when the chain is broken. */
export function kindOf(spec: TSpec, table: TTable, f: TField, depth = 0): TKind | null {
  if (depth > 12) return null;
  switch (f.type) {
    case 'sequence': case 'integer': return 'int';
    case 'float': return 'float';
    case 'boolean': return 'bool';
    case 'date': return 'date';
    case 'datetime': return 'datetime';
    case 'reference': {
      const t = spec.tables.find((x) => x.id === f.table);
      const tf = t?.fields.find((x) => x.id === f.field);
      return t && tf ? kindOf(spec, t, tf, depth + 1) : null;
    }
    case 'lookup': {
      const via = table.fields.find((x) => x.id === f.via);
      if (!via || via.type !== 'reference') return null;
      const t = spec.tables.find((x) => x.id === via.table);
      const tf = t?.fields.find((x) => x.id === f.field);
      return t && tf ? kindOf(spec, t, tf, depth + 1) : null;
    }
    default: return 'text';
  }
}

function valueFits(v: unknown, kind: TKind): boolean {
  switch (kind) {
    case 'int': return typeof v === 'number' && Number.isInteger(v);
    case 'float': return typeof v === 'number' && Number.isFinite(v);
    case 'bool': return typeof v === 'boolean';
    case 'date': return typeof v === 'string' && isRealDate(v);
    case 'datetime': return typeof v === 'string' && isRealDatetime(v);
    default: return typeof v === 'string' && v.length >= 1 && v.length <= limits.maxEnumValueLength;
  }
}

export function countRange(c: NonNullable<TTable['perParent']>['count']): { min: number; max: number; mean: number } {
  if (c.mode === 'fixed') return { min: c.n, max: c.n, mean: c.n };
  if (c.mode === 'range') return { min: c.min, max: c.max, mean: (c.min + c.max) / 2 };
  const tot = c.weights.reduce((a, b) => a + b, 0) || 1;
  return { min: Math.min(...c.values), max: Math.max(...c.values), mean: c.values.reduce((a, v, i) => a + v * (c.weights[i] ?? 0), 0) / tot };
}

/** Table order, parents first. Returns null on a cycle. Mirrors order() in the engine. */
export function tableOrder(spec: TSpec): number[] | null {
  const deps = new Map<number, Set<number>>();
  for (const t of spec.tables) {
    const d = new Set<number>();
    for (const f of t.fields) if (f.type === 'reference') d.add(f.table);
    if (t.perParent) d.add(t.perParent.parent);
    deps.set(t.id, d);
  }
  const out: number[] = [];
  const done = new Set<number>();
  while (out.length < spec.tables.length) {
    const next = spec.tables.find((t) => !done.has(t.id) && [...(deps.get(t.id) ?? [])].every((d) => done.has(d)));
    if (!next) return null;
    out.push(next.id);
    done.add(next.id);
  }
  return out;
}

/** Expected row count per table (children use the mean count, the engine computes the exact number). */
export function estimateRows(spec: TSpec): Map<number, number> {
  const rows = new Map<number, number>();
  for (const id of tableOrder(spec) ?? spec.tables.map((t) => t.id)) {
    const t = spec.tables.find((x) => x.id === id);
    if (!t) continue;
    if (t.perParent) rows.set(id, Math.round((rows.get(t.perParent.parent) ?? 0) * countRange(t.perParent.count).mean));
    else rows.set(id, t.rows ?? 0);
  }
  return rows;
}

export function checkSpec(spec: TSpec, add: TAdd): void {
  const tNames = new Set<string>();
  const tIds = new Set<number>();
  spec.tables.forEach((t, ti) => {
    if (tIds.has(t.id)) add(['tables', ti, 'id'], 'Duplicate table id');
    tIds.add(t.id);
    if (tNames.has(t.name.toLowerCase())) add(['tables', ti, 'name'], `Duplicate table name "${t.name}"`);
    tNames.add(t.name.toLowerCase());
  });
  spec.tables.forEach((t, ti) => checkTable(spec, t, ['tables', ti], add));
  if (spec.format === 'xlsx') {
    const rows = estimateRows(spec);
    spec.tables.forEach((t, ti) => {
      const n = rows.get(t.id) ?? 0;
      if (n > limits.xlsxMaxRows) add(['tables', ti, 'rows'], `Excel files are limited to ${limits.xlsxMaxRows} rows per table here (table has about ${n}). Use CSV, Parquet or NDJSON for larger data.`);
    });
  }
  if (spec.format === 'sql') {
    const lim = DIALECT_INFO[spec.sql.dialect].maxIdent;
    spec.tables.forEach((t, ti) => {
      if (t.name.length > lim) add(['tables', ti, 'name'], `${DIALECT_INFO[spec.sql.dialect].label} allows names up to ${lim} characters`);
      t.fields.forEach((f, fi) => { if (f.name.length > lim) add(['tables', ti, 'fields', fi, 'name'], `${DIALECT_INFO[spec.sql.dialect].label} allows names up to ${lim} characters`); });
    });
  }
  if (!tableOrder(spec)) add(['tables'], 'Tables reference each other in a cycle');
  const rows = estimateRows(spec);
  const total = [...rows.values()].reduce((a, b) => a + b, 0);
  if (total > limits.maxTotalRows) add(['tables'], `Total rows across tables (about ${total.toLocaleString('en-US')}) exceed ${limits.maxTotalRows.toLocaleString('en-US')}`);
  spec.tables.forEach((t, ti) => {
    const n = rows.get(t.id) ?? 0;
    if (t.perParent && (n < 1 || n > limits.maxRows)) add(['tables', ti], `Table "${t.name}" would get about ${n.toLocaleString('en-US')} rows from its parent; allowed 1 to ${limits.maxRows.toLocaleString('en-US')}`);
    if (t.uniquePair) {
      const [a, b] = t.uniquePair.map((id) => t.fields.find((f) => f.id === id));
      if (a?.type === 'reference' && b?.type === 'reference') {
        const space = (rows.get(a.table) ?? 0) * (rows.get(b.table) ?? 0);
        if (space > limits.maxPairSpace || n > space) add(['tables', ti, 'rows'], `Unique pairs need rows <= ${Math.min(space, limits.maxPairSpace).toLocaleString('en-US')}`);
      }
    }
  });
}

function checkTable(spec: TSpec, t: TTable, path: (string | number)[], add: TAdd): void {
  if (t.perParent) {
    if (t.rows !== undefined) add([...path, 'rows'], 'A table with a per-parent count must not also set rows');
    const par = spec.tables.find((x) => x.id === t.perParent?.parent);
    if (!par || par.id === t.id) add([...path, 'perParent', 'parent'], 'Parent table not found');
    const via = t.fields.find((f) => f.id === t.perParent?.via);
    if (!via || via.type !== 'reference' || via.table !== t.perParent.parent) add([...path, 'perParent', 'via'], 'The per-parent field must be a reference to the parent table');
    const c = t.perParent.count;
    if (c.mode === 'range' && c.min > c.max) add([...path, 'perParent', 'count'], 'Minimum is above maximum');
    if (c.mode === 'weighted' && (c.values.length !== c.weights.length || c.weights.reduce((a, b) => a + b, 0) <= 0)) add([...path, 'perParent', 'count'], 'Weighted counts need one positive weight per value');
  } else if (t.rows === undefined) add([...path, 'rows'], 'Rows is required');
  if (t.uniquePair) {
    const [a, b] = t.uniquePair;
    const fa = t.fields.find((f) => f.id === a);
    const fb = t.fields.find((f) => f.id === b);
    if (a === b || fa?.type !== 'reference' || fb?.type !== 'reference') add([...path, 'uniquePair'], 'Unique pair needs two different reference fields');
    if (t.perParent && (t.perParent.via === a || t.perParent.via === b)) add([...path, 'uniquePair'], 'Unique pair cannot include the per-parent field');
  }
  const names = new Set<string>();
  const ids = new Set<number>();
  const pos = new Map<number, number>();
  t.fields.forEach((f, i) => {
    if (names.has(f.name.toLowerCase())) add([...path, 'fields', i, 'name'], `Duplicate field name "${f.name}"`);
    names.add(f.name.toLowerCase());
    if (ids.has(f.id)) add([...path, 'fields', i, 'id'], 'Duplicate field id');
    ids.add(f.id);
    pos.set(f.id, i);
  });
  t.fields.forEach((f, i) => checkField(spec, t, f, i, pos, [...path, 'fields', i], add));
}

function checkField(spec: TSpec, t: TTable, f: TField, idx: number, pos: Map<number, number>, path: (string | number)[], add: TAdd): void {
  const before = (id: number) => (pos.get(id) ?? Infinity) < idx;
  switch (f.type) {
    case 'integer':
      if (f.min > f.max) add([...path, 'max'], 'Maximum must be at least the minimum');
      if (f.unique) {
        if (f.distribution !== 'uniform') add([...path, 'distribution'], 'Unique integers must use the uniform distribution');
        const span = f.max - f.min + 1;
        if (span > limits.maxUniqueIntegerSpan) add([...path, 'max'], `Unique range may span at most ${limits.maxUniqueIntegerSpan.toLocaleString('en-US')} values`);
        if (!t.perParent && t.rows !== undefined && span < t.rows) add([...path, 'max'], `Range holds ${span.toLocaleString('en-US')} values but the table needs ${t.rows.toLocaleString('en-US')} unique rows`);
      }
      break;
    case 'float':
      if (f.min > f.max) add([...path, 'max'], 'Maximum must be at least the minimum');
      break;
    case 'date':
      if (f.min > f.max) add([...path, 'max'], 'Latest date must not be before earliest');
      if (f.after) {
        const src = t.fields.find((x) => x.id === f.after?.field);
        if (!src || !before(src.id)) add([...path, 'after', 'field'], 'Pick a field listed before this one');
        else if (kindOf(spec, t, src) !== 'date') add([...path, 'after', 'field'], 'Pick a date field');
      }
      break;
    case 'datetime':
      if (f.min > f.max) add([...path, 'max'], 'Latest must not be before earliest');
      break;
    case 'email':
    case 'username': {
      const nf = f.nameFrom;
      if (!nf) break;
      const need = (key: 'first' | 'last' | 'full', id: number, want: TField['type']) => {
        const src = t.fields.find((x) => x.id === id);
        if (!src || !before(src.id) || src.type !== want) add([...path, 'nameFrom', key], `Pick a ${want.replace('_', ' ')} field listed before this one`);
      };
      if ('full' in nf) need('full', nf.full, 'full_name');
      else { need('first', nf.first, 'first_name'); need('last', nf.last, 'last_name'); }
      break;
    }
    case 'enum':
      if (new Set(f.values).size !== f.values.length) add([...path, 'values'], 'Values must be different from each other');
      if (f.weights && (f.weights.length !== f.values.length || f.weights.reduce((a, b) => a + b, 0) <= 0)) add([...path, 'weights'], 'Give one weight per value; at least one above zero');
      break;
    case 'sentence':
      if (f.minWords > f.maxWords) add([...path, 'maxWords'], 'Maximum must be at least the minimum');
      break;
    case 'pattern': {
      const p = parsePattern(f.pattern);
      if (!p.ok) add([...path, 'pattern'], p.error);
      else if (f.unique && !p.hasRowNumber) add([...path, 'unique'], 'A unique pattern must contain {n}');
      break;
    }
    case 'reference': {
      const par = spec.tables.find((x) => x.id === f.table);
      const tgt = par?.fields.find((x) => x.id === f.field);
      if (!par || par.id === t.id) add([...path, 'table'], 'A reference must point at another table');
      else if (!tgt || !isKeyField(tgt) || tgt.nullable) add([...path, 'field'], 'Point at a non-null key field (sequence, uuid, or a unique field)');
      break;
    }
    case 'lookup': {
      const via = t.fields.find((x) => x.id === f.via);
      if (!via || via.type !== 'reference' || !before(via.id)) add([...path, 'via'], 'Choose a reference field listed before this one');
      else {
        const par = spec.tables.find((x) => x.id === via.table);
        if (!par?.fields.some((x) => x.id === f.field)) add([...path, 'field'], 'Field not found in the referenced table');
      }
      break;
    }
    default:
  }
  if (f.rules.length > 0) {
    if (isKeyField(f)) add([...path, 'rules'], 'Rules are not allowed on key fields');
    const own = kindOf(spec, t, f);
    f.rules.forEach((r, ri) => {
      const rp = [...path, 'rules', ri];
      const src = t.fields.find((x) => x.id === r.when.field);
      if (!src || !before(src.id)) { add([...rp, 'when', 'field'], 'A rule may only look at fields listed before its own field'); return; }
      const sk = kindOf(spec, t, src);
      if (!sk) { add([...rp, 'when', 'field'], 'Field type could not be resolved'); return; }
      const op = r.when.op;
      if (op === 'in') {
        const v = r.when.value;
        if (!Array.isArray(v) || v.length < 1 || v.some((x) => !valueFits(x, sk))) add([...rp, 'when', 'value'], 'Give a list of values that fit the field type');
      } else if (op !== 'is_null' && op !== 'not_null') {
        if (!valueFits(r.when.value, sk)) add([...rp, 'when', 'value'], 'Value does not fit the field type');
        if ((sk === 'bool' || sk === 'text') && op !== 'eq' && op !== 'ne') add([...rp, 'when', 'op'], 'Only equals / not equals apply to this type');
      }
      if (r.then.action === 'set_value') {
        if (f.type === 'reference') add([...rp, 'then', 'action'], 'References can only be set to empty');
        else if (!own || !valueFits(r.then.value, own)) add([...rp, 'then', 'value'], 'Value does not fit this field type');
      }
    });
  }
}
