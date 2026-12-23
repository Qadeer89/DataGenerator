/** Home page sample panel. Works on rows that were generated at build time; loads no engine and sends nothing. */
import samples from '../data/samples.json';
import { pageOf, statusTone, type TRow } from './sample-view';

type TName = 'customers' | 'orders';
type TFormat = 'table' | 'json' | 'sql' | 'csv';
const MIME = { json: 'application/json', sql: 'application/sql', csv: 'text/csv' } as const;
const TONE = { ok: 'bg-success', off: 'bg-slate-400', warn: 'bg-warning' } as const;

const root = document.querySelector<HTMLElement>('[data-sample]');
if (root) {
  const one = <T extends Element>(sel: string) => root.querySelector<T & HTMLElement>(sel)!;
  const state = { seed: 0, table: 'customers' as TName, format: 'table' as TFormat, page: 0 };
  const source = () => samples.seeds[state.seed]!;

  const el = (tag: string, text?: string, className?: string) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  };

  const render = () => {
    const files = source().tables[state.table];
    const rows = JSON.parse(files.json) as TRow[];
    const view = pageOf(rows, state.page);
    state.page = view.page;
    const isTable = state.format === 'table';
    one('[data-view-table]').hidden = !isTable;
    one('[data-view-text]').hidden = isTable;
    one('[data-seed]').textContent = String(source().seed);
    one('[data-range]').textContent = isTable ? view.label : `All ${rows.length} sample rows`;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-page]')) {
      b.disabled = !isTable || (b.dataset.page === 'first' || b.dataset.page === 'prev' ? view.page === 0 : view.page === view.pages - 1);
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-format]')) b.setAttribute('aria-pressed', String(b.dataset.format === state.format));
    if (state.format !== 'table') {
      one('[data-view-text]').textContent = files[state.format];
      return;
    }
    const columns = Object.keys(rows[0] ?? {});
    const head = el('tr');
    head.append(...columns.map((c) => { const th = el('th', c); th.setAttribute('scope', 'col'); return th; }));
    one('thead').replaceChildren(head);
    one('tbody').replaceChildren(...view.items.map((r) => {
      const tr = el('tr');
      tr.append(...columns.map((c) => {
        const tone = statusTone(r[c]);
        if (!tone) return el('td', r[c] === null ? '' : String(r[c]));
        const td = el('td');
        const wrap = el('span', undefined, 'inline-flex items-center gap-2 font-semibold');
        wrap.append(el('span', undefined, `h-1.5 w-1.5 rounded-full ${TONE[tone]}`), String(r[c]));
        td.append(wrap);
        return td;
      }));
      return tr;
    }));
  };

  one<HTMLSelectElement>('#sample-table').addEventListener('change', (e) => { state.table = (e.target as HTMLSelectElement).value as TName; state.page = 0; render(); });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    if (b.dataset.format) state.format = b.dataset.format as TFormat;
    else if (b.dataset.page) state.page = { first: 0, prev: state.page - 1, next: state.page + 1, last: Number.MAX_SAFE_INTEGER }[b.dataset.page as 'first' | 'prev' | 'next' | 'last'];
    else if (b.hasAttribute('data-refresh')) {
      state.seed = (state.seed + 1) % samples.seeds.length;
      state.page = 0;
      one('[data-sample-status]').textContent = `Showing the sample for seed ${source().seed}.`;
    } else if (b.hasAttribute('data-download')) {
      const format = state.format === 'table' ? 'csv' : state.format;
      const url = URL.createObjectURL(new Blob([source().tables[state.table][format]], { type: MIME[format] }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `sample-${state.table}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    } else return;
    render();
  });
  for (const c of root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-enable]')) c.disabled = false;
  render();
}
