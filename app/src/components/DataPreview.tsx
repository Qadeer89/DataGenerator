import { useEffect, useRef, useState, type RefObject } from 'react';
import { WorkerStalledError, type EngineClient } from '../lib/engine-client';
import { entrySuffix, readStoredZip, sampleSpec, SAMPLE_MAX_CHARS, type TPreviewFormat } from '../lib/preview-sample';
import { validateSpec, type TSpec, type TTable } from '../lib/schema';
import { BTN, ERR } from '../lib/ui';

const TABS = [['table', 'Table'], ['json', 'JSON'], ['sql', 'SQL'], ['csv', 'CSV']] as const;

interface IDataPreviewProps {
  client: RefObject<EngineClient | null>;
  ready: boolean;
  spec: TSpec | null;
  table: TTable;
  preview: { columns: string[]; rows: unknown[][]; totalRows: number; tableId: number } | null;
  previewError: string | null;
  busy: boolean;
  canDownload: boolean;
  seed: number;
  onBusy: (busy: boolean) => void;
  onStall: () => void;
  onDownload: () => void;
  onNewSeed: () => void;
}

export function DataPreview({ client, ready, spec, table, preview, previewError, busy, canDownload, seed, onBusy, onStall, onDownload, onNewSeed }: IDataPreviewProps) {
  const [tab, setTab] = useState<'table' | TPreviewFormat>('table');
  const [text, setText] = useState<{ key: string; body: string } | { key: string; error: string } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve()); // the worker accepts one run at a time
  const latest = useRef('');
  const key = tab === 'table' || !spec ? '' : `${tab}:${table.id}:${JSON.stringify(spec)}`;

  useEffect(() => {
    latest.current = key;
    if (!key || tab === 'table' || !spec || !ready || busy) return;
    const timer = setTimeout(() => {
      queue.current = queue.current.then(async () => {
        const c = client.current;
        if (!c || latest.current !== key) return;
        onBusy(true);
        try {
          const small = validateSpec(sampleSpec(spec, tab));
          if (!small.ok) throw new Error('A 10 row sample is not possible with these settings. Use the Table tab.');
          const outcome = await c.startRun(small.spec, { kind: 'blob' }, () => {}).done;
          if (outcome.status !== 'done' || !outcome.result.blob) return;
          let bytes = new Uint8Array(await new Blob([outcome.result.blob]).arrayBuffer());
          if (small.spec.tables.length > 1) {
            const suffix = entrySuffix(table.name, tab);
            const entry = readStoredZip(bytes).find((e) => e.name.endsWith(suffix));
            if (!entry) throw new Error('The sample for this table was not found.');
            bytes = new Uint8Array(entry.data);
          }
          const body = new TextDecoder().decode(bytes);
          setText({ key, body: body.length > SAMPLE_MAX_CHARS ? `${body.slice(0, SAMPLE_MAX_CHARS)}\n(sample shortened)` : body });
        } catch (e) {
          if (e instanceof WorkerStalledError) onStall();
          setText({ key, error: e instanceof Error ? e.message : String(e) });
        } finally {
          onBusy(false);
        }
      });
    }, 350);
    return () => clearTimeout(timer);
    // `key` covers the spec, the table and the tab.
  }, [key, ready, busy]);

  const current = text?.key === key ? text : null;

  return (
    <section className="panel overflow-hidden lg:col-span-2" aria-labelledby="prev-h">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 id="prev-h" className="text-base font-bold">Preview of {table.name} (first 10 rows)</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg" role="group" aria-label="Preview format">
            {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} data-testid={`preview-${id}`} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          <button type="button" className={BTN} onClick={onNewSeed} disabled={busy}>New seed</button>
          <button type="button" className={BTN} onClick={onDownload} disabled={!canDownload}>Download</button>
        </div>
      </div>

      <div className="p-4 empty:hidden">
        {!spec && <p className="text-sm text-body">Fix the highlighted problems to see a preview.</p>}
        {tab === 'table' && previewError && <p className={ERR} role="alert">{previewError}</p>}
        {spec && !previewError && (tab === 'table' ? !preview : !current) && <p className="text-sm text-body" role="status">The preview appears when the generator has loaded.</p>}
      </div>

      {tab === 'table' && spec && preview && (
        <div className="overflow-x-auto" data-testid="preview" data-table-id={preview.tableId} tabIndex={0} role="region" aria-label="Preview rows">
          <table className="data-table">
            <thead><tr>{preview.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {preview.rows.map((r, i) => (
                <tr key={i}>{r.map((v, j) => <td key={j}>{v === null ? <span className="text-muted">(empty)</span> : String(v)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tab !== 'table' && spec && current && ('error' in current
        ? <p className={`${ERR} px-4 pb-4`} role="alert">{current.error}</p>
        : <pre className="max-h-96 overflow-auto bg-surface p-4 font-mono text-xs leading-relaxed text-body" data-testid="preview-text" tabIndex={0}>{current.body}</pre>)}

      <p className="border-t border-line px-4 py-3 text-xs text-muted">
        Seed {seed}.{spec && preview ? ` This table will have ${preview.totalRows.toLocaleString('en-US')} rows.` : ''}
        {tab !== 'table' && ' This is a 10 row sample from the real export; reference values can differ in the full file.'}
      </p>
    </section>
  );
}
