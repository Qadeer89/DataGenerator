import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIELD_TYPES, LIMITS, validateSpec, estimateOutputBytes, type TField, type TFieldType, type TSpec } from '../lib/schema';
import { DEFAULT_FIELDS, FIELD_META, defaultName, makeField, retype } from '../lib/field-meta';
import { EngineClient, type IBootState } from '../lib/engine-client';
import type { IFeatureReport, IRunResult, TSinkRequest } from '../lib/protocol';
import { chooseSink } from '../lib/sink-choice';
import { cleanupOrphans, downloadBlob, downloadFromOpfs, holdRunLock, newRunId, removeStaging } from '../lib/storage';
import { BTN, BTN_PRIMARY, CARD, ERR, INPUT, LABEL } from '../lib/ui';
import { FieldCard } from './FieldCard';
import { NumInput } from './NumInput';

type TFormat = 'csv' | 'json';
type TEngine = { state: 'loading'; boot: IBootState } | { state: 'ready'; version: string; streamId: string; bootMs: number } | { state: 'error'; message: string };
type TRun =
  | { state: 'idle' }
  | { state: 'running'; id: number; rows: number; total: number; bytes: number; elapsedMs: number }
  | { state: 'done'; result: IRunResult; fileName: string; notes: string[] }
  | { state: 'failed'; message: string }
  | { state: 'cancelled' };

const fmtBytes = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtInt = (n: number) => n.toLocaleString('en-US');

export default function Generator() {
  const [fields, setFields] = useState<TField[]>(DEFAULT_FIELDS);
  const [nextId, setNextId] = useState(DEFAULT_FIELDS.length + 1);
  const [tableName, setTableName] = useState('customers');
  const [rows, setRows] = useState(1000);
  const [seed, setSeed] = useState(20240601);
  const [format, setFormat] = useState<TFormat>('csv');
  const [nullValue, setNullValue] = useState<'' | 'NULL' | '\\N'>('');
  const [formulaGuard, setFormulaGuard] = useState(true);
  const [storage, setStorage] = useState<'auto' | 'memory'>('auto');
  const [addType, setAddType] = useState<TFieldType>('integer');

  const [engine, setEngine] = useState<TEngine>({ state: 'loading', boot: { step: 0, total: 6, label: 'Starting' } });
  const [features, setFeatures] = useState<IFeatureReport | null>(null);
  const [preview, setPreview] = useState<{ columns: string[]; rows: unknown[][] } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [run, setRun] = useState<TRun>({ state: 'idle' });
  const clientRef = useRef<EngineClient | null>(null);
  const previewSeq = useRef(0);

  const rawSpec = useMemo(
    () => ({ version: 1 as const, seed, rows, format, csv: { nullValue, formulaGuard }, table: { name: tableName, fields } }),
    [seed, rows, format, nullValue, formulaGuard, tableName, fields],
  );
  const validation = useMemo(() => validateSpec(rawSpec), [rawSpec]);
  const fieldErrors = useMemo(() => {
    const map = new Map<number, string[]>();
    const general: string[] = [];
    if (!validation.ok) {
      for (const e of validation.errors) {
        const m = /^table\.fields\.(\d+)/.exec(e.path);
        const idx = m ? Number(m[1]) : -1;
        const f = fields[idx];
        if (f) map.set(f.id, [...(map.get(f.id) ?? []), e.message]);
        else general.push(e.path ? `${e.path}: ${e.message}` : e.message);
      }
    }
    return { map, general };
  }, [validation, fields]);

  // Boot the engine once. The worker never touches the network except for our own origin.
  useEffect(() => {
    const client = new EngineClient();
    clientRef.current = client;
    client.onBoot = (boot) => setEngine({ state: 'loading', boot });
    const base = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    client.boot(base).then(
      (r) => setEngine({ state: 'ready', version: r.engineVersion, streamId: r.streamId, bootMs: r.bootMs }),
      (e: Error) => setEngine({ state: 'error', message: e.message }),
    );
    void client.probe().then(setFeatures);
    void cleanupOrphans();
    return () => {
      client.terminate();
      clientRef.current = null;
    };
  }, []);

  // Live preview, debounced; stale answers are dropped.
  const specForPreview = validation.ok ? validation.spec : null;
  useEffect(() => {
    if (engine.state !== 'ready' || !specForPreview || run.state === 'running') return;
    const seq = ++previewSeq.current;
    const t = setTimeout(() => {
      clientRef.current?.preview(specForPreview, 10).then(
        (p) => { if (seq === previewSeq.current) { setPreview(p); setPreviewError(null); } },
        (e: Error) => { if (seq === previewSeq.current) setPreviewError(e.message); },
      );
    }, 350);
    return () => clearTimeout(t);
  }, [engine.state, specForPreview, run.state]);

  const updateField = useCallback((id: number, f: TField) => setFields((fs) => fs.map((x) => (x.id === id ? f : x))), []);
  const addField = () => {
    if (fields.length >= LIMITS.maxFields) return;
    setFields((fs) => [...fs, makeField(addType, nextId, defaultName(addType, fs.map((f) => f.name)))]);
    setNextId((n) => n + 1);
  };
  const duplicate = (f: TField) => {
    if (fields.length >= LIMITS.maxFields) return;
    const copy = { ...structuredClone(f), id: nextId, name: defaultName(f.type, fields.map((x) => x.name)) } as TField;
    setFields((fs) => { const i = fs.findIndex((x) => x.id === f.id); const out = [...fs]; out.splice(i + 1, 0, copy); return out; });
    setNextId((n) => n + 1);
  };
  const move = (idx: number, dir: -1 | 1) => setFields((fs) => { const j = idx + dir; if (j < 0 || j >= fs.length) return fs; const out = [...fs]; [out[idx], out[j]] = [out[j] as TField, out[idx] as TField]; return out; });

  const estimate = validation.ok ? validation.estimatedBytes : estimateOutputBytes({ rows: Math.min(Math.max(rows, 1), LIMITS.maxRows), format, table: { fields } });
  const canRun = engine.state === 'ready' && validation.ok && run.state !== 'running';

  async function generate() {
    const client = clientRef.current;
    if (!client || !validation.ok || engine.state !== 'ready') return;
    const spec: TSpec = validation.spec;
    const choice = chooseSink({
      hasFilePicker: typeof window.showSaveFilePicker === 'function',
      opfsSyncHandle: features?.opfsSyncHandle ?? false,
      quotaBytes: features?.quotaBytes ?? null,
      usageBytes: features?.usageBytes ?? null,
      estimatedBytes: validation.estimatedBytes,
      preference: storage,
    });
    if (!choice.ok) { setRun({ state: 'failed', message: choice.reason }); return; }
    const fileName = `${spec.table.name}.${spec.format}`;
    let sink: TSinkRequest;
    const runId = newRunId();
    // The save dialog needs the click's user gesture, so it must come before any other await.
    if (choice.kind === 'fsa') {
      try {
        const handle = await window.showSaveFilePicker!({
          suggestedName: fileName,
          types: [{ description: spec.format === 'csv' ? 'CSV file' : 'JSON file', accept: spec.format === 'csv' ? { 'text/csv': ['.csv'] } : { 'application/json': ['.json'] } }],
        });
        sink = { kind: 'fsa', handle };
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') { setRun({ state: 'cancelled' }); return; }
        setRun({ state: 'failed', message: e instanceof Error ? e.message : 'Could not open the save dialog' });
        return;
      }
    } else if (choice.kind === 'opfs') sink = { kind: 'opfs', runId };
    else sink = { kind: 'blob' };

    const release = await holdRunLock(runId);
    let keepLock = false;
    try {
      setRun({ state: 'running', id: -1, rows: 0, total: spec.rows, bytes: 0, elapsedMs: 0 });
      const { id, done } = client.startRun(spec, sink, (p) => setRun((r) => (r.state === 'running' ? { ...r, ...p } : r)));
      setRun((r) => (r.state === 'running' ? { ...r, id } : r));
      const outcome = await done;
      if (outcome.status === 'cancelled') { setRun({ state: 'cancelled' }); return; }
      const { result } = outcome;
      if (result.sink === 'opfs') {
        await downloadFromOpfs(runId, fileName);
        keepLock = true; // keep the lock until the staging copy is removed
        setTimeout(() => { void removeStaging(runId).finally(release); }, 120_000);
      } else if (result.blob) downloadBlob(result.blob, fileName);
      setRun({ state: 'done', result, fileName, notes: choice.notes });
    } catch (e) {
      setRun({ state: 'failed', message: e instanceof Error ? e.message : String(e) });
      if (sink.kind === 'opfs') void removeStaging(runId);
    } finally {
      if (!keepLock) release();
    }
  }

  const progressPct = run.state === 'running' ? Math.min(100, Math.floor((run.rows / run.total) * 100)) : 0;
  const rate = run.state === 'running' && run.elapsedMs > 500 ? Math.round(run.rows / (run.elapsedMs / 1000)) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="schema-h">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="schema-h" className="text-lg font-semibold">1. Describe your table</h2>
            <p className="text-sm text-slate-600">Each field becomes a column. Order here is the column order.</p>
          </div>
          <div className="w-48">
            <label className={LABEL} htmlFor="table-name">Table / file name</label>
            <input id="table-name" className={INPUT} value={tableName} maxLength={80} spellCheck={false} onChange={(e) => setTableName(e.target.value)} />
          </div>
        </div>
        <ul className="space-y-3" aria-label="Fields">
          {fields.map((f, i) => (
            <FieldCard key={f.id} field={f} index={i} count={fields.length} errors={fieldErrors.map.get(f.id) ?? []}
              onChange={(nf) => updateField(f.id, nf)} onRetype={(t) => updateField(f.id, retype(f, t))}
              onMove={(d) => move(i, d)} onDuplicate={() => duplicate(f)} onDelete={() => setFields((fs) => fs.filter((x) => x.id !== f.id))} />
          ))}
        </ul>
        <div className={`${CARD} mt-3 flex flex-wrap items-end gap-3`}>
          <div className="min-w-[12rem] flex-1">
            <label className={LABEL} htmlFor="add-type">Add a field</label>
            <select id="add-type" className={INPUT} value={addType} onChange={(e) => setAddType(e.target.value as TFieldType)}>
              {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_META[t].label}</option>)}
            </select>
          </div>
          <button type="button" className={BTN} onClick={addField} disabled={fields.length >= LIMITS.maxFields}>Add field</button>
          <span className="text-xs text-slate-500">{fields.length} of {LIMITS.maxFields} fields</span>
        </div>
      </section>

      <div className="space-y-6">
        <section className={CARD} aria-labelledby="out-h">
          <h2 id="out-h" className="text-lg font-semibold">2. Choose the output</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL} htmlFor="rows">Rows (max {fmtInt(LIMITS.maxRows)})</label>
              <NumInput id="rows" value={rows} integer min={1} max={LIMITS.maxRows} onCommit={setRows} />
            </div>
            <div>
              <label className={LABEL} htmlFor="format">Format</label>
              <select id="format" className={INPUT} value={format} onChange={(e) => setFormat(e.target.value as TFormat)}>
                <option value="csv">CSV</option>
                <option value="json">JSON (array of objects)</option>
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="seed">Seed (same seed, same data)</label>
              <div className="flex gap-2">
                <NumInput id="seed" value={seed} integer min={0} max={LIMITS.maxSeed} onCommit={setSeed} />
                <button type="button" className={BTN} onClick={() => setSeed(crypto.getRandomValues(new Uint32Array(1))[0] as number)} aria-label="Pick a random seed">Random</button>
              </div>
            </div>
            {format === 'csv' && (
              <div>
                <label className={LABEL} htmlFor="nullv">Empty values are written as</label>
                <select id="nullv" className={INPUT} value={nullValue} onChange={(e) => setNullValue(e.target.value as '' | 'NULL' | '\\N')}>
                  <option value="">nothing (empty cell)</option>
                  <option value="NULL">NULL</option>
                  <option value="\N">\N</option>
                </select>
              </div>
            )}
          </div>
          {format === 'csv' && (
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input className="mt-1" type="checkbox" checked={formulaGuard} onChange={(e) => setFormulaGuard(e.target.checked)} />
              <span>Protect against spreadsheet formula injection (adds a <code>'</code> before text starting with = + - @). Turn off only if you control how the file is opened. International phone numbers start with + and are affected.</span>
            </label>
          )}
          <div className="mt-3">
            <label className={LABEL} htmlFor="storage">How to write the file</label>
            <select id="storage" className={INPUT} value={storage} onChange={(e) => setStorage(e.target.value as 'auto' | 'memory')}>
              <option value="auto">Automatic (recommended)</option>
              <option value="memory">Memory only (up to 256 MB, nothing staged in browser storage)</option>
            </select>
          </div>
          <p className="mt-3 text-xs text-slate-500">Estimated size: about {fmtBytes(estimate)} (rough guess).</p>
          {(fieldErrors.general.length > 0) && (
            <ul className="mt-2" role="alert">{fieldErrors.general.map((m, i) => <li key={i} className={ERR}>{m}</li>)}</ul>
          )}
        </section>

        <section className={CARD} aria-labelledby="gen-h">
          <h2 id="gen-h" className="text-lg font-semibold">3. Generate</h2>
          {engine.state === 'loading' && (
            <div className="mt-2" role="status" aria-live="polite">
              <p className="text-sm text-slate-700" data-testid="engine-status">Loading the generator in your browser: {engine.boot.label} ({engine.boot.step + 1} of {engine.boot.total}). First visit downloads about 26 MB, later visits use your browser cache.</p>
              <div className="mt-2 h-2 overflow-hidden rounded bg-slate-200"><div className="h-full bg-indigo-600 transition-all" style={{ width: `${((engine.boot.step + 1) / engine.boot.total) * 100}%` }} /></div>
            </div>
          )}
          {engine.state === 'error' && <p className={ERR} role="alert" data-testid="engine-error">The generator could not start: {engine.message}</p>}
          {engine.state === 'ready' && <p className="mt-1 text-xs text-slate-500" data-testid="engine-status">Engine ready ({(engine.bootMs / 1000).toFixed(1)} s). Engine {engine.version}.</p>}

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} onClick={() => void generate()} disabled={!canRun} data-testid="generate">Generate and download</button>
            {run.state === 'running' && <button type="button" className={BTN} onClick={() => clientRef.current?.cancel(run.id)}>Cancel</button>}
          </div>

          <div aria-live="polite" className="mt-3 text-sm" data-testid="run-status">
            {run.state === 'running' && (
              <div>
                <div className="h-2 overflow-hidden rounded bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct} aria-label="Generation progress">
                  <div className="h-full bg-indigo-600" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="mt-1 text-slate-700">{fmtInt(run.rows)} of {fmtInt(run.total)} rows ({progressPct}%){rate ? `, about ${fmtInt(rate)} rows/s` : ''}</p>
              </div>
            )}
            {run.state === 'done' && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-900" data-testid="run-done">
                <p className="font-medium">Done: {run.fileName}</p>
                <p>{fmtInt(run.result.rows)} rows, {fmtBytes(run.result.bytes)} in {(run.result.ms / 1000).toFixed(1)} s. Written via: {({ fsa: 'the file you picked', opfs: 'browser storage, then downloaded', blob: 'memory' } as const)[run.result.sink]}.</p>
                <p className="text-xs">Checksum (CRC32): <span data-testid="crc32">{run.result.crc32.toString(16).padStart(8, '0')}</span> · Bytes: <span data-testid="bytes">{run.result.bytes}</span></p>
                {run.notes.map((n, i) => <p key={i} className="text-xs">{n}</p>)}
              </div>
            )}
            {run.state === 'failed' && <p className={ERR} role="alert" data-testid="run-failed">{run.message}</p>}
            {run.state === 'cancelled' && <p className="text-slate-700">Cancelled. Partial output was removed.</p>}
          </div>
          <p className="mt-3 text-xs text-slate-500">Your data is created in this tab and never sent to a server. Close the tab and it is gone.</p>
        </section>
      </div>

      <section className={`${CARD} lg:col-span-2`} aria-labelledby="prev-h">
        <h2 id="prev-h" className="text-lg font-semibold">Preview (first 10 rows)</h2>
        {!validation.ok && <p className="mt-2 text-sm text-slate-600">Fix the highlighted problems to see a preview.</p>}
        {previewError && <p className={ERR} role="alert">{previewError}</p>}
        {validation.ok && !preview && !previewError && <p className="mt-2 text-sm text-slate-600">The preview appears when the generator has loaded.</p>}
        {validation.ok && preview && (
          <div className="mt-2 overflow-x-auto" data-testid="preview">
            <table className="min-w-full text-left text-sm">
              <thead><tr>{preview.columns.map((c) => <th key={c} scope="col" className="whitespace-nowrap border-b border-slate-200 px-2 py-1 font-semibold text-slate-700">{c}</th>)}</tr></thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i} className="odd:bg-slate-50">{r.map((v, j) => <td key={j} className="whitespace-nowrap px-2 py-1 text-slate-800">{v === null ? <span className="text-slate-400">(empty)</span> : String(v)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
