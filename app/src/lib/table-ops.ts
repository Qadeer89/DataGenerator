import type { TField, TTable } from './schema';

/** Remove a table or a field and everything that depended on it (references, lookups, rules, date links, per-parent links). */
export function prune(tables: readonly TTable[], remove: { tableId?: number; field?: { tableId: number; fieldId: number } }): TTable[] {
  const gone = new Set<string>();
  const key = (t: number, f: number) => `${t}:${f}`;
  let ts = tables.filter((t) => t.id !== remove.tableId).map((t) => ({ ...t, fields: [...t.fields] }));
  if (remove.field) gone.add(key(remove.field.tableId, remove.field.fieldId));
  const live = new Set(ts.map((t) => t.id));
  let changed = true;
  while (changed) {
    changed = false;
    ts = ts.map((t) => {
      const keep: TField[] = [];
      for (const f of t.fields) {
        const dead =
          gone.has(key(t.id, f.id)) ||
          (f.type === 'reference' && (!live.has(f.table) || gone.has(key(f.table, f.field)))) ||
          (f.type === 'lookup' && (gone.has(key(t.id, f.via)) || !t.fields.some((x) => x.id === f.via))) ||
          (f.type === 'lookup' && (() => {
            const via = t.fields.find((x) => x.id === f.via);
            return via?.type === 'reference' && gone.has(key(via.table, f.field));
          })());
        if (dead) { gone.add(key(t.id, f.id)); changed = true; } else keep.push(f);
      }
      return { ...t, fields: keep };
    });
  }
  return ts.map((t) => {
    const fields = t.fields.map((f) => {
      let g = f;
      if (g.rules.some((r) => gone.has(key(t.id, r.when.field)))) g = { ...g, rules: g.rules.filter((r) => !gone.has(key(t.id, r.when.field))) } as TField;
      if (g.type === 'date' && g.after && gone.has(key(t.id, g.after.field))) g = { ...g, after: null };
      if ((g.type === 'email' || g.type === 'username') && g.nameFrom) {
        const ids = 'full' in g.nameFrom ? [g.nameFrom.full] : [g.nameFrom.first, g.nameFrom.last];
        if (ids.some((id) => gone.has(key(t.id, id)))) g = { ...g, nameFrom: null };
      }
      return g;
    });
    const out: TTable = { ...t, fields };
    if (out.perParent && (!live.has(out.perParent.parent) || gone.has(key(t.id, out.perParent.via)))) {
      delete out.perParent;
      out.rows = 1000;
    }
    if (out.uniquePair && out.uniquePair.some((id) => gone.has(key(t.id, id)))) delete out.uniquePair;
    return out;
  });
}
