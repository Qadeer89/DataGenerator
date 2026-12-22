import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIELD_TYPES, LIMITS, validateSpec, type TField, type TFieldType, type TSpec, type TTable } from '../lib/schema';
import { DEFAULT_FIELDS, FIELD_META, defaultName, firstReferenceTarget, makeField, retype, suggestNameFrom } from '../lib/field-meta';
import { EngineClient, WorkerStalledError, type IBootState } from '../lib/engine-client';
import type { IFeatureReport, IRunResult, TSinkRequest } from '../lib/protocol';
import { DIALECTS, DIALECT_INFO, FORMATS, FORMAT_IDS, PARQUET_CODECS, isTabular, type TDialect, type TFormatId, type TParquetCodec } from '../lib/formats';
import { outputFile } from '../lib/output';
import { shopExample } from '../lib/examples';
import { exportSchema, importSchema } from '../lib/schema-file';
import { isKeyField, kindOf } from '../lib/schema-checks';
import { chooseSink } from '../lib/sink-choice';
import { cleanupOrphans, downloadBlob, downloadFromOpfs, holdRunLock, newRunId, removeStaging } from '../lib/storage';
import { prune } from '../lib/table-ops';
import { BTN, BTN_PRIMARY, CARD, ERR, INPUT, LABEL } from '../lib/ui';
import { FieldCard } from './FieldCard';
import { NumInput } from './NumInput';
import { TableConfig } from './TableConfig';

type TEngine = { state: 'loading'; boot: IBootState } | { state: 'ready'; version: string; streamId: string; bootMs: number } | { state: 'error'; message: string };
type TRun =
  | { state: 'idle' }
  | { state: 'running'; id: number; rows: number; total: number; bytes: number; elapsedMs: number }
  | { state: 'done'; result: IRunResult; fileName: string; notes: string[] }
  | { state: 'failed'; message: string }
  | { state: 'cancelled' };

const fmtBytes = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtInt = (n: number) => n.toLocaleString('en-US');
const hex = (n: number) => n.toString(16).padStart(8, '0');

const INITIAL_TABLE: TTable = { id: 1, name: 'customers', rows: 1000, fields: DEFAULT_FIELDS };

export default function Generator() {
  const [tables, setTables] = useState<TTable[]>([INITIAL_TABLE]);
  const [activeId, setActiveId] = useState(1);
  const [nextFieldId, setNextFieldId] = useState(100);
  const [nextTableId, setNextTableId] = useState(2);
  const [seed, setSeed] = useState(20240601);
  const [format, setFormat] = useState<TFormatId>('csv');
  const [dialect, setDialect] = useState<TDialect>('postgresql');
  const [batchSize, setBatchSize] = useState(500);
  const [dropTables, setDropTables] = useState(false);
  const [codec, setCodec] = useState<TParquetCodec>('snappy');
  const [nullValue, setNullValue] = useState<'' | 'NULL' | '\\N'>('');
  const [formulaGuard, setFormulaGuard] = useState(true);
  const [storage, setStorage] = useState<'auto' | 'memory'>('auto');
  const [addType, setAddType] = useState<TFieldType>('integer');
  const [schemaMsg, setSchemaMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [engine, setEngine] = useState<TEngine>({ state: 'loading', boot: { step: 0, total: 6, label: 'Starting' } });
  const [features, setFeatures] = useState<IFeatureReport | null>(null);
  const [preview, setPreview] = useState<{ columns: string[]; rows: unknown[][]; totalRows: number; tableId: number } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [run, setRun] = useState<TRun>({ state: 'idle' });
  const clientRef = useRef<EngineClient | null>(null);
  const previewSeq = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const active = tables.find((t) => t.id === activeId) ?? (tables[0] as TTable);
  const draft = useMemo(
    () => ({ version: 2 as const, seed, format, sql: { dialect, batchSize, dropTables }, parquet: { compression: codec }, csv: { nullValue, formulaGuard }, tables }),
    [seed, format, dialect, batchSize, dropTables, codec, nullValue, formulaGuard, tables],
  );
  const validation = useMemo(() => validateSpec(draft), [draft]);
  const kindFor = useCallback((table: TTable) => (f: TField) => kindOf(draft as unknown as TSpec, table, f), [draft]);

  const errs = useMemo(() => {
    const fieldMap = new Map<string, string[]>();
    const tableMap = new Map<number, string[]>();
    const general: string[] = [];
    if (!validation.ok) {
      for (const e of validation.errors) {
        const m = /^tables\.(\d+)(?:\.fields\.(\d+))?/.exec(e.path);
        const t = m ? tables[Number(m[1])] : undefined;
        const f = t && m?.[2] !== undefined ? t.fields[Number(m[2])] : undefined;
        if (t && f) fieldMap.set(`${t.id}:${f.id}`, [...(fieldMap.get(`${t.id}:${f.id}`) ?? []), e.message]);
        else if (t) tableMap.set(t.id, [...(tableMap.get(t.id) ?? []), e.message]);
        else general.push(e.path ? `${e.path}: ${e.message}` : e.message);
      }
    }
    return { fieldMap, tableMap, general };
  }, [validation, tables]);

  const [engineEpoch, setEngineEpoch] = useState(0); // bumped to replace a stalled worker

  // Boot the engine once (and again after a stall). The worker never touches the network except for our own origin.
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
  }, [engineEpoch]);

  const restartEngine = useCallback(() => {
    setEngine({ state: 'loading', boot: { step: 0, total: 6, label: 'Restarting' } });
    setEngineEpoch((n) => n + 1);
  }, []);

  // Live preview of the active table, debounced; stale answers are dropped.
  const specForPreview = validation.ok ? validation.spec : null;
  useEffect(() => {
    if (engine.state !== 'ready' || !specForPreview || run.state === 'running') return;
    const seq = ++previewSeq.current;
    const tid = active.id;
    const t = setTimeout(() => {
      clientRef.current?.preview(specForPreview, tid, 10).then(
        (p) => { if (seq === previewSeq.current) { setPreview({ ...p, tableId: tid }); setPreviewError(null); } },
        (e: Error) => { if (e instanceof WorkerStalledError) restartEngine(); if (seq === previewSeq.current) setPreviewError(e.message); },
      );
    }, 350);
    return () => clearTimeout(t);
  }, [engine.state, specForPreview, run.state, active.id, restartEngine]);

  const updateTable = useCallback((t: TTable) => setTables((ts) => ts.map((x) => (x.id === t.id ? t : x))), []);
  const setFields = (fn: (fs: TField[]) => TField[]) => setTables((ts) => ts.map((t) => (t.id === activeId ? { ...t, fields: fn(t.fields) } : t)));
  const updateField = (id: number, f: TField) => setFields((fs) => fs.map((x) => (x.id === id ? f : x)));

  const addField = () => {
    if (active.fields.length >= LIMITS.maxFields) return;
    const base = makeField(addType, nextFieldId, defaultName(addType, active.fields.map((f) => f.name)));
    const nf = base.type === 'reference' ? { ...base, ...(firstReferenceTarget(tables, active.id) ?? {}) } as TField
      : base.type === 'email' || base.type === 'username' ? { ...base, nameFrom: suggestNameFrom(active.fields) } as TField
        : base;
    setFields((fs) => [...fs, nf]);
    setNextFieldId((n) => n + 1);
  };
  const duplicate = (f: TField) => {
    if (active.fields.length >= LIMITS.maxFields) return;
    const copy = { ...structuredClone(f), id: nextFieldId, name: defaultName(f.type, active.fields.map((x) => x.name)) } as TField;
    setFields((fs) => { const i = fs.findIndex((x) => x.id === f.id); const out = [...fs]; out.splice(i + 1, 0, copy); return out; });
    setNextFieldId((n) => n + 1);
  };
  const move = (idx: number, dir: -1 | 1) => setFields((fs) => { const j = idx + dir; if (j < 0 || j >= fs.length) return fs; const out = [...fs]; [out[idx], out[j]] = [out[j] as TField, out[idx] as TField]; return out; });

  const addTable = () => {
    if (tables.length >= LIMITS.maxTables) return;
    const id = nextTableId;
    setTables((ts) => [...ts, { id, name: `table_${id}`, rows: 100, fields: [makeField('sequence', nextFieldId, 'id'), makeField('first_name', nextFieldId + 1, 'first_name')] }]);
    setNextFieldId((n) => n + 2);
    setNextTableId((n) => n + 1);
    setActiveId(id);
  };
  const deleteTable = () => {
    if (tables.length === 1) return;
    const rest = prune(tables, { tableId: active.id });
    setTables(rest);
    setActiveId((rest[0] as TTable).id);
  };
  const setParent = (parentId: number | null) => {
    if (parentId === null) {
      const { perParent: _drop, ...rest } = active;
      void _drop;
      updateTable({ ...rest, rows: 1000 });
      return;
    }
    const parent = tables.find((t) => t.id === parentId);
    const key = parent?.fields.find((f) => isKeyField(f) && !f.nullable);
    if (!parent || !key) return;
    let via = active.fields.find((f) => f.type === 'reference' && f.table === parentId);
    let fields = active.fields;
    if (!via) {
      via = { ...makeField('reference', nextFieldId, defaultName('reference', active.fields.map((f) => f.name)).replace(/^reference/, `${parent.name}_id`)), table: parentId, field: key.id } as TField;
      fields = [via, ...fields];
      setNextFieldId((n) => n + 1);
    }
    const { rows: _rows, ...rest } = active;
    void _rows;
    updateTable({ ...rest, fields, perParent: { parent: parentId, via: via.id, count: { mode: 'range', min: 1, max: 5 } } });
  };

  const loadExample = () => {
    const ex = shopExample(1000);
    setTables(ex.tables);
    setSeed(ex.seed);
    setActiveId(1);
    setNextFieldId(100);
    setNextTableId(3);
    setSchemaMsg({ kind: 'ok', text: 'Loaded the customers and orders example.' });
  };

  const saveSchema = () => {
    if (!validation.ok || engine.state !== 'ready') return;
    const text = exportSchema(validation.spec, engine.version, engine.streamId);
    downloadBlob(new Blob([text], { type: 'application/json' }), 'test-data-schema.json');
    setSchemaMsg({ kind: 'ok', text: 'Schema saved. It contains only your settings, no generated data.' });
  };
  const loadSchema = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > LIMITS.maxSchemaFileBytes) { setSchemaMsg({ kind: 'error', text: 'That file is too large for a schema.' }); return; }
    const r = importSchema(await file.text(), engine.state === 'ready' ? engine.version : '', engine.state === 'ready' ? engine.streamId : '');
    if (!r.ok) { setSchemaMsg({ kind: 'error', text: r.error }); return; }
    const s = r.spec;
    setTables(s.tables as TTable[]);
    setSeed(s.seed);
    setFormat(s.format);
    setDialect(s.sql.dialect);
    setBatchSize(s.sql.batchSize);
    setDropTables(s.sql.dropTables);
    setCodec(s.parquet.compression);
    setNullValue(s.csv.nullValue);
    setFormulaGuard(s.csv.formulaGuard);
    setActiveId((s.tables[0] as { id: number }).id);
    setNextTableId(Math.max(...s.tables.map((t) => t.id)) + 1);
    setNextFieldId(Math.max(100, ...s.tables.flatMap((t) => t.fields.map((f) => f.id))) + 1);
    setSchemaMsg({ kind: 'ok', text: `Schema loaded.${r.note ? ' ' + r.note : ''}` });
  };

  const estimate = validation.ok ? validation.estimatedBytes : null;
  const canRun = engine.state === 'ready' && validation.ok && run.state !== 'running';

  async function generate() {
    const client = clientRef.current;
    if (!client || !validation.ok || engine.state !== 'ready') return;
    const spec: TSpec = validation.spec;
    const out = outputFile(spec);
    const choice = chooseSink({
      hasFilePicker: typeof window.showSaveFilePicker === 'function',
      opfsSyncHandle: features?.opfsSyncHandle ?? false,
      quotaBytes: features?.quotaBytes ?? null,
      usageBytes: features?.usageBytes ?? null,
      estimatedBytes: validation.estimatedBytes,
      preference: storage,
    });
    if (!choice.ok) { setRun({ state: 'failed', message: choice.reason }); return; }
    const fileName = out.fileName;
    let sink: TSinkRequest;
    const runId = newRunId();
    // The save dialog needs the click's user gesture, so it must come before any other await.
    if (choice.kind === 'fsa') {
      try {
        const handle = await window.showSaveFilePicker!({
          suggestedName: fileName,
          types: [{ description: out.zip ? 'ZIP archive' : FORMATS[spec.format].label, accept: { [out.mime]: [`.${out.ext}`] } }],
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
      const totalGuess = [...validation.estimatedRows.values()].reduce((a, b) => a + b, 0);
      setRun({ state: 'running', id: -1, rows: 0, total: totalGuess, bytes: 0, elapsedMs: 0 });
      const { id, done } = client.startRun(spec, sink, (p) => setRun((r) => (r.state === 'running' ? { ...r, ...p } : r)));
      setRun((r) => (r.state === 'running' ? { ...r, id } : r));
      const outcome = await done;
      if (outcome.status === 'cancelled') { setRun({ state: 'cancelled' }); return; }
      const { result } = outcome;
      if (result.sink === 'opfs') {
        await downloadFromOpfs(runId, fileName);
        keepLock = true; // keep the lock until the staging copy is removed
        setTimeout(() => { void removeStaging(runId).finally(release); }, 120_000);
      } else if (result.blob) downloadBlob(new Blob([result.blob], { type: out.mime }), fileName);
      setRun({ state: 'done', result, fileName, notes: choice.notes });
    } catch (e) {
      if (e instanceof WorkerStalledError) restartEngine();
      setRun({ state: 'failed', message: e instanceof Error ? e.message : String(e) });
      if (sink.kind === 'opfs') void removeStaging(runId);
    } finally {
      if (!keepLock) release();
    }
  }

  const progressPct = run.state === 'running' ? Math.min(100, Math.floor((run.rows / Math.max(1, run.total)) * 100)) : 0;
  const rate = run.state === 'running' && run.elapsedMs > 500 ? Math.round(run.rows / (run.elapsedMs / 1000)) : null;
  const estRows = validation.ok ? validation.estimatedRows : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="schema-h">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="schema-h" className="text-lg font-semibold">1. Describe your tables</h2>
            <p className="text-sm text-slate-600">Each field becomes a column. Add more tables and link them with reference fields.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={loadExample} data-testid="load-example">Load customers + orders example</button>
            <button type="button" className={BTN} onClick={saveSchema} disabled={!validation.ok || engine.state !== 'ready'} data-testid="save-schema">Save schema</button>
            <button type="button" className={BTN} onClick={() => fileInput.current?.click()} data-testid="load-schema">Load schema</button>
            <input ref={fileInput} type="file" accept="application/json,.json" className="sr-only" aria-label="Schema file" data-testid="schema-file"
              onChange={(e) => { void loadSchema(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        {schemaMsg && <p role="status" className={schemaMsg.kind === 'error' ? ERR : 'mb-2 text-xs text-emerald-800'} data-testid="schema-msg">{schemaMsg.text}</p>}

        <div role="tablist" aria-label="Tables" className="mb-3 flex flex-wrap items-center gap-1">
          {tables.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === active.id} data-testid={`tab-${t.name}`}
              className={`rounded-md border px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-300 ${t.id === active.id ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
              onClick={() => setActiveId(t.id)}>
              {t.name}{errs.tableMap.has(t.id) || t.fields.some((f) => errs.fieldMap.has(`${t.id}:${f.id}`)) ? ' (!)' : ''}
            </button>
          ))}
          <button type="button" className={BTN} onClick={addTable} disabled={tables.length >= LIMITS.maxTables} data-testid="add-table">Add table</button>
        </div>

        <TableConfig table={active} tables={tables} estimatedRows={estRows?.get(active.id) ?? 0} errors={errs.tableMap.get(active.id) ?? []}
          onChange={updateTable} onSetParent={setParent} onDelete={deleteTable} />

        <ul className="mt-3 space-y-3" aria-label={`Fields of ${active.name}`}>
          {active.fields.map((f, i) => (
            <FieldCard key={f.id} field={f} index={i} count={active.fields.length} errors={errs.fieldMap.get(`${active.id}:${f.id}`) ?? []}
              table={active} tables={tables} kindOf={kindFor(active)}
              onChange={(nf) => updateField(f.id, nf)}
              onRetype={(t) => updateField(f.id, t === 'reference' ? ({ ...retype(f, t), ...(firstReferenceTarget(tables, active.id) ?? {}) } as TField)
                : t === 'email' || t === 'username' ? ({ ...retype(f, t), nameFrom: suggestNameFrom(active.fields.slice(0, i)) } as TField) : retype(f, t))}
              onMove={(d) => move(i, d)} onDuplicate={() => duplicate(f)}
              onDelete={() => setTables((ts) => prune(ts, { field: { tableId: active.id, fieldId: f.id } }))} />
          ))}
        </ul>
        <div className={`${CARD} mt-3 flex flex-wrap items-end gap-3`}>
          <div className="min-w-[12rem] flex-1">
            <label className={LABEL} htmlFor="add-type">Add a field</label>
            <select id="add-type" className={INPUT} value={addType} onChange={(e) => setAddType(e.target.value as TFieldType)}>
              {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_META[t].label}</option>)}
            </select>
          </div>
          <button type="button" className={BTN} onClick={addField} disabled={active.fields.length >= LIMITS.maxFields}>Add field</button>
          <span className="text-xs text-slate-500">{active.fields.length} of {LIMITS.maxFields} fields</span>
        </div>
      </section>

      <div className="space-y-6">
        <section className={CARD} aria-labelledby="out-h">
          <h2 id="out-h" className="text-lg font-semibold">2. Choose the output</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL} htmlFor="format">Format</label>
              <select id="format" className={INPUT} value={format} onChange={(e) => setFormat(e.target.value as TFormatId)}>
                {FORMAT_IDS.map((f) => <option key={f} value={f}>{FORMATS[f].label}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="seed">Seed (same seed, same data)</label>
              <div className="flex gap-2">
                <NumInput id="seed" value={seed} integer min={0} max={LIMITS.maxSeed} onCommit={setSeed} />
                <button type="button" className={BTN} onClick={() => setSeed(crypto.getRandomValues(new Uint32Array(1))[0] as number)} aria-label="Pick a random seed">Random</button>
              </div>
            </div>
            {isTabular(format) && (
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
          {format === 'sql' && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className={LABEL} htmlFor="dialect">SQL dialect</label>
                <select id="dialect" className={INPUT} value={dialect} onChange={(e) => setDialect(e.target.value as TDialect)}>
                  {DIALECTS.map((d) => <option key={d} value={d}>{DIALECT_INFO[d].label}{DIALECT_INFO[d].level === 'L2' ? ' (syntax checked only)' : ''}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="batch">Rows per INSERT (1 to 1000)</label>
                <NumInput id="batch" value={batchSize} integer min={1} max={1000} onCommit={setBatchSize} />
              </div>
              <label className="col-span-2 flex items-start gap-2 text-sm">
                <input className="mt-1" type="checkbox" checked={dropTables} onChange={(e) => setDropTables(e.target.checked)} />
                <span>Include DROP TABLE statements (off by default; they delete existing tables with the same names when you run the script).</span>
              </label>
              <p className="col-span-2 text-xs text-slate-600" data-testid="dialect-note">{DIALECT_INFO[dialect].verified}{tables.length > 1 ? ' Several tables: files are numbered, run them in order.' : ''}</p>
            </div>
          )}
          {format === 'parquet' && (
            <div className="mt-3 max-w-xs">
              <label className={LABEL} htmlFor="codec">Compression</label>
              <select id="codec" className={INPUT} value={codec} onChange={(e) => setCodec(e.target.value as TParquetCodec)}>
                {PARQUET_CODECS.map((c) => <option key={c} value={c}>{c === 'none' ? 'none' : c}</option>)}
              </select>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-600" data-testid="format-note">Checked: {FORMATS[format].verified}{FORMATS[format].note ? ' ' + FORMATS[format].note : ''}</p>
          {isTabular(format) && (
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
          <p className="mt-3 text-xs text-slate-500" data-testid="estimate">
            {estimate !== null ? <>Estimated size: about {fmtBytes(estimate)} (rough guess){tables.length > 1 ? `, delivered as one ZIP with ${tables.length} ${format.toUpperCase()} files` : ''}.</> : 'Fix the highlighted problems to see an estimate.'}
          </p>
          {errs.general.length > 0 && <ul className="mt-2" role="alert">{errs.general.map((m, i) => <li key={i} className={ERR}>{m}</li>)}</ul>}
        </section>

        <section className={CARD} aria-labelledby="gen-h">
          <h2 id="gen-h" className="text-lg font-semibold">3. Generate</h2>
          {engine.state === 'loading' && (
            <div className="mt-2" role="status" aria-live="polite">
              <p className="text-sm text-slate-700" data-testid="engine-status">Loading the generator in your browser: {engine.boot.label} ({engine.boot.step + 1} of {engine.boot.total}). First visit downloads about 26 MB, later visits use your browser cache.</p>
              <div className="mt-2 h-2 overflow-hidden rounded bg-slate-200"><div className="h-full bg-brand-600 transition-all" style={{ width: `${((engine.boot.step + 1) / engine.boot.total) * 100}%` }} /></div>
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
                  <div className="h-full bg-brand-600" style={{ width: `${progressPct}%` }} />
                </div>
                <p className="mt-1 text-slate-700">{fmtInt(run.rows)} of {fmtInt(run.total)} rows ({progressPct}%){rate ? `, about ${fmtInt(rate)} rows/s` : ''}</p>
              </div>
            )}
            {run.state === 'done' && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-900" data-testid="run-done">
                <p className="font-medium">Done: {run.fileName}</p>
                <p>{fmtInt(run.result.rows)} rows, {fmtBytes(run.result.bytes)} in {(run.result.ms / 1000).toFixed(1)} s. Written via: {({ fsa: 'the file you picked', opfs: 'browser storage, then downloaded', blob: 'memory' } as const)[run.result.sink]}.</p>
                <ul className="mt-1 text-xs">
                  {run.result.tables.map((t) => (
                    <li key={t.name}>{t.name}: {fmtInt(t.rows)} rows, {t.bytes} bytes, CRC32 <span data-testid={`crc-${t.name}`}>{hex(t.crc32)}</span></li>
                  ))}
                </ul>
                <p className="text-xs">File size: <span data-testid="bytes">{run.result.bytes}</span> bytes{run.result.tables.length === 1 ? <> · CRC32: <span data-testid="crc32">{hex(run.result.crc32)}</span></> : null}</p>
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
        <h2 id="prev-h" className="text-lg font-semibold">Preview of {active.name} (first 10 rows)</h2>
        {!validation.ok && <p className="mt-2 text-sm text-slate-600">Fix the highlighted problems to see a preview.</p>}
        {previewError && <p className={ERR} role="alert">{previewError}</p>}
        {validation.ok && !preview && !previewError && <p className="mt-2 text-sm text-slate-600">The preview appears when the generator has loaded.</p>}
        {validation.ok && preview && (
          <div className="mt-2 overflow-x-auto" data-testid="preview" data-table-id={preview.tableId}>
            <table className="min-w-full text-left text-sm">
              <thead><tr>{preview.columns.map((c) => <th key={c} scope="col" className="whitespace-nowrap border-b border-slate-200 px-2 py-1 font-semibold text-slate-700">{c}</th>)}</tr></thead>
              <tbody>
                {preview.rows.map((r, i) => (
                  <tr key={i} className="odd:bg-slate-50">{r.map((v, j) => <td key={j} className="whitespace-nowrap px-2 py-1 text-slate-800">{v === null ? <span className="text-slate-400">(empty)</span> : String(v)}</td>)}</tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-slate-500">This table will have {fmtInt(preview.totalRows)} rows.</p>
          </div>
        )}
      </section>
    </div>
  );
}
