/** Pure helpers for the home page sample panel. No DOM, no engine. */
export const PAGE_SIZE = 5;

export type TRow = Record<string, string | number | boolean | null>;

export function pageOf<T>(rows: T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  const start = p * size;
  const items = rows.slice(start, start + size);
  return { page: p, pages, items, label: `${start + 1}–${start + items.length} of ${rows.length} sample rows` };
}

/** Status words get a coloured dot next to the word, so colour is never the only signal. */
export function statusTone(value: unknown): 'ok' | 'off' | 'warn' | null {
  if (value === 'Active' || value === 'paid') return 'ok';
  if (value === 'Inactive') return 'off';
  if (value === 'shipped' || value === 'refunded') return 'warn';
  return null;
}
