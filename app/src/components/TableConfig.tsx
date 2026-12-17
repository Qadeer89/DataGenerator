import { LIMITS, type TCount, type TTable } from '../lib/schema';
import { BTN, ERR, INPUT, LABEL } from '../lib/ui';
import { NumInput } from './NumInput';

interface ITableConfigProps {
  table: TTable;
  tables: TTable[];
  estimatedRows: number;
  errors: string[];
  onChange: (t: TTable) => void;
  onSetParent: (parentId: number | null) => void;
  onDelete: () => void;
}

const fmtInt = (n: number) => n.toLocaleString('en-US');

export function TableConfig({ table, tables, estimatedRows, errors, onChange, onSetParent, onDelete }: ITableConfigProps) {
  const others = tables.filter((t) => t.id !== table.id);
  const pp = table.perParent;
  const c = pp?.count;
  const refs = table.fields.filter((f) => f.type === 'reference');
  const setCount = (count: TCount) => pp && onChange({ ...table, perParent: { ...pp, count } });
  const weightedText = c?.mode === 'weighted' ? c.values.map((v, i) => `${v}:${c.weights[i] ?? 0}`).join(', ') : '';
  const pairSelect = (slot: 0 | 1) => (
    <select aria-label={`Unique pair field ${slot + 1}`} className={INPUT} value={table.uniquePair?.[slot] ?? 0}
      onChange={(e) => { const cur = table.uniquePair ?? [0, 0]; const next: [number, number] = [cur[0], cur[1]]; next[slot] = Number(e.target.value); onChange({ ...table, uniquePair: next }); }}>
      <option value={0}>(choose)</option>
      {refs.filter((f) => f.id !== pp?.via).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
  );
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" data-testid="table-config">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={LABEL} htmlFor="table-name">Table / file name</label>
          <input id="table-name" className={INPUT} value={table.name} maxLength={80} spellCheck={false} onChange={(e) => onChange({ ...table, name: e.target.value })} />
        </div>
        <div>
          <label className={LABEL} htmlFor="table-mode">How many rows</label>
          <select id="table-mode" className={INPUT} value={pp ? String(pp.parent) : 'fixed'} onChange={(e) => onSetParent(e.target.value === 'fixed' ? null : Number(e.target.value))}>
            <option value="fixed">A fixed number of rows</option>
            {others.map((t) => <option key={t.id} value={t.id}>Rows for each row of {t.name}</option>)}
          </select>
        </div>
        {!pp && (
          <div>
            <label className={LABEL} htmlFor="table-rows">Rows (max {fmtInt(LIMITS.maxRows)})</label>
            <NumInput id="table-rows" value={table.rows ?? 1} integer min={1} max={LIMITS.maxRows} onCommit={(n) => onChange({ ...table, rows: n })} />
          </div>
        )}
        {pp && c && (
          <div>
            <label className={LABEL} htmlFor="count-mode">Rows per parent row</label>
            <select id="count-mode" className={INPUT} value={c.mode} onChange={(e) => {
              const m = e.target.value;
              setCount(m === 'fixed' ? { mode: 'fixed', n: 3 } : m === 'range' ? { mode: 'range', min: 1, max: 5 } : { mode: 'weighted', values: [0, 1, 2], weights: [1, 2, 1] });
            }}>
              <option value="fixed">Exactly N</option>
              <option value="range">Between min and max</option>
              <option value="weighted">Weighted choice</option>
            </select>
          </div>
        )}
        {pp && c?.mode === 'fixed' && <div><label className={LABEL} htmlFor="count-n">Rows per parent</label><NumInput id="count-n" value={c.n} integer min={0} max={LIMITS.maxPerParent} onCommit={(n) => setCount({ mode: 'fixed', n })} /></div>}
        {pp && c?.mode === 'range' && (<>
          <div><label className={LABEL} htmlFor="count-min">Minimum</label><NumInput id="count-min" value={c.min} integer min={0} max={LIMITS.maxPerParent} onCommit={(n) => setCount({ ...c, min: n })} /></div>
          <div><label className={LABEL} htmlFor="count-max">Maximum</label><NumInput id="count-max" value={c.max} integer min={0} max={LIMITS.maxPerParent} onCommit={(n) => setCount({ ...c, max: n })} /></div>
        </>)}
        {pp && c?.mode === 'weighted' && (
          <div className="sm:col-span-2">
            <label className={LABEL} htmlFor="count-w">Count:weight pairs, comma separated</label>
            <input id="count-w" key={weightedText} className={INPUT} defaultValue={weightedText} spellCheck={false}
              onBlur={(e) => {
                const pairs = e.target.value.split(',').map((s) => s.trim().split(':').map(Number));
                const ok = pairs.length > 0 && pairs.every((x) => x.length === 2 && x.every(Number.isFinite));
                if (ok) setCount({ mode: 'weighted', values: pairs.map((x) => x[0] as number), weights: pairs.map((x) => x[1] as number) });
              }} />
          </div>
        )}
      </div>
      {refs.filter((f) => f.id !== pp?.via).length >= 2 && !pp && (
        <div className="mt-3">
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!table.uniquePair} onChange={(e) => {
              const r = refs.slice(0, 2);
              onChange({ ...table, uniquePair: e.target.checked && r.length === 2 ? [(r[0] as { id: number }).id, (r[1] as { id: number }).id] : undefined });
            }} />
            Each pair of these two references appears only once (many-to-many link table)
          </label>
          {table.uniquePair && <div className="mt-2 grid max-w-md grid-cols-2 gap-2">{pairSelect(0)}{pairSelect(1)}</div>}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-600" data-testid="table-rows-info">
        {pp ? `About ${fmtInt(estimatedRows)} rows (the exact number is decided by the generator from the seed).` : `${fmtInt(estimatedRows)} rows.`}
      </p>
      {errors.length > 0 && <ul className="mt-2" role="alert">{errors.map((m, i) => <li key={i} className={ERR}>{m}</li>)}</ul>}
      <div className="mt-2"><button type="button" className={BTN} onClick={onDelete} disabled={tables.length === 1}>Delete this table</button></div>
    </div>
  );
}
