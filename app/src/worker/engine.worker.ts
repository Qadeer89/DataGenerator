/// <reference lib="webworker" />
import { nextChunkRows, type IChunkSample } from '../lib/chunking';
import limits from '../lib/limits.json' with { type: 'json' };
import type { TFromWorker, TToWorker, IFeatureReport } from '../lib/protocol';
import { ZipWriter } from '../lib/zip';
import { openSink, type ISink } from './sinks';

interface IPyProxy {
  getBuffer(type: 'u8'): { data: Uint8Array; release(): void };
  destroy(): void;
}
interface IPyRun {
  next(table: number, start: number, n: number): IPyProxy;
  static_bytes(index: number): IPyProxy;
  table_info(): string;
  stats(): string;
  destroy(): void;
}
interface IPyodide {
  loadPackage(name: string): Promise<unknown>;
  runPython(code: string): unknown;
  pyimport(name: string): { configure(s: string): void; preview(spec: string, tableId: number, n: number): string; Run(spec: string): IPyRun; ENGINE_VERSION: string; STREAM_ID: string };
  FS: { writeFile(path: string, data: string): void };
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: TFromWorker) => ctx.postMessage(m);
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

let py: ReturnType<IPyodide['pyimport']> | null = null;
let busy = false;
let cancelId = -1;

async function boot(baseUrl: string) {
  const t0 = performance.now();
  const labels = ['Python runtime', 'NumPy', 'pandas', 'Arrow', 'Time zone data', 'Generator engine'];
  const step = (i: number) => post({ type: 'boot-progress', step: i, total: labels.length, label: labels[i] ?? '' });
  try {
    step(0);
    const mod = (await import(/* @vite-ignore */ baseUrl + 'runtime/pyodide.mjs')) as { loadPyodide(o: { indexURL: string }): Promise<IPyodide> };
    const pyodide = await mod.loadPyodide({ indexURL: baseUrl + 'runtime/' });
    const pkgs = ['numpy', 'pandas', 'pyarrow', 'tzdata'];
    for (let i = 0; i < pkgs.length; i++) {
      step(i + 1);
      await pyodide.loadPackage(pkgs[i] as string);
    }
    step(5);
    for (const file of ['tdg_engine.py', 'tdg_formats.py', 'tdg_formats2.py']) {
      const src = await (await fetch(baseUrl + 'py/' + file)).text();
      pyodide.FS.writeFile('/home/pyodide/' + file, src);
    }
    pyodide.runPython("import sys\nif '/home/pyodide' not in sys.path: sys.path.insert(0, '/home/pyodide')");
    py = pyodide.pyimport('tdg_engine');
    py.configure(JSON.stringify(limits));
    post({ type: 'ready', engineVersion: String(py.ENGINE_VERSION), streamId: String(py.STREAM_ID), bootMs: Math.round(performance.now() - t0) });
  } catch (e) {
    post({ type: 'boot-error', message: e instanceof Error ? e.message : String(e) });
  }
}

async function probe() {
  const report: IFeatureReport = { opfsSyncHandle: false, quotaBytes: null, usageBytes: null, webLocks: !!navigator.locks };
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('probe.tmp', { create: true });
    const ah = await fh.createSyncAccessHandle();
    ah.write(new Uint8Array([1]), { at: 0 });
    ah.flush();
    ah.close();
    await root.removeEntry('probe.tmp');
    report.opfsSyncHandle = true;
  } catch {
    report.opfsSyncHandle = false;
  }
  try {
    const est = await navigator.storage.estimate();
    report.quotaBytes = est.quota ?? null;
    report.usageBytes = est.usage ?? null;
  } catch {
    /* unavailable */
  }
  post({ type: 'features', report });
}

async function run(id: number, specObj: unknown, sinkReq: Extract<TToWorker, { type: 'run' }>['sink']) {
  if (!py) throw new Error('Engine is not ready');
  const spec = specObj as { tables: { fields: unknown[] }[] };
  const maxFields = Math.max(...spec.tables.map((t) => t.fields.length));
  const deviceMemory = (navigator as { deviceMemory?: number }).deviceMemory;
  const t0 = performance.now();
  let sink: ISink | null = null;
  let pyRun: ReturnType<typeof py.Run> | null = null;
  try {
    sink = await openSink(sinkReq);
    pyRun = py.Run(JSON.stringify(specObj));
    const infos = JSON.parse(pyRun.table_info()) as { index: number; name: string; rows: number; file: string; static: boolean }[];
    const totalRows = infos.reduce((a, t) => a + t.rows, 0);
    const multi = infos.length > 1;
    const activeSink = sink;
    let fileBytes = 0;
    const emit = async (b: Uint8Array) => {
      fileBytes += b.byteLength;
      await activeSink.write(b);
    };
    const zip = multi ? new ZipWriter(emit) : null;
    let done = 0;
    let lastPost = 0;
    // Every post is also the heartbeat the page watches: one before and at most one per 100 ms after each chunk.
    const progress = () => {
      lastPost = performance.now();
      post({ type: 'progress', id, rows: done, total: totalRows, bytes: fileBytes, elapsedMs: lastPost - t0 });
    };
    progress();
    for (const info of infos) {
      if (zip) await zip.startEntry(info.file);
      if (info.static) {
        const proxy = pyRun.static_bytes(info.index);
        const buf = proxy.getBuffer('u8');
        try { await zip?.write(buf.data); } finally { buf.release(); proxy.destroy(); }
      }
      let last: IChunkSample | null = null;
      for (let start = 0; start < info.rows; ) {
        if (cancelId === id) {
          await sink.abort();
          sink = null;
          post({ type: 'cancelled', id });
          return;
        }
        const n = Math.min(nextChunkRows(last, maxFields, deviceMemory), info.rows - start);
        const chunkStart = performance.now();
        const proxy = pyRun.next(info.index, start, n);
        const buf = proxy.getBuffer('u8');
        const size = buf.data.byteLength;
        try {
          if (zip) await zip.write(buf.data);
          else await emit(buf.data);
        } finally {
          buf.release();
          proxy.destroy();
        }
        done += n;
        start += n;
        last = { rows: n, bytes: size, ms: performance.now() - chunkStart };
        if (performance.now() - lastPost > 100 || start >= info.rows) progress();
        await tick(); // lets a cancel message get through between chunks
      }
      if (zip) {
        const st = JSON.parse(pyRun.stats()) as { crc: number[]; bytes: number[] };
        await zip.endEntry((st.crc[info.index] as number) >>> 0, st.bytes[info.index] as number);
      }
    }
    post({ type: 'finalizing', id }); // flushing a large file to disk can take a while
    if (zip) await zip.finish();
    const st = JSON.parse(pyRun.stats()) as { crc: number[]; bytes: number[]; rows: number[] };
    const tables = infos.map((t) => ({ name: t.name, rows: st.rows[t.index] as number, bytes: st.bytes[t.index] as number, crc32: (st.crc[t.index] as number) >>> 0 }));
    const closed = await sink.close();
    const result = { rows: totalRows, bytes: fileBytes, crc32: multi ? 0 : (tables[0]?.crc32 ?? 0), tables, ms: Math.round(performance.now() - t0), sink: sink.kind, blob: closed.blob };
    sink = null;
    post({ type: 'done', id, result });
  } catch (e) {
    if (sink) await sink.abort();
    post({ type: 'error', id, message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  } finally {
    pyRun?.destroy();
  }
}

ctx.onmessage = (ev: MessageEvent<TToWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case 'boot':
      void boot(m.baseUrl);
      break;
    case 'probe':
      void probe();
      break;
    case 'cancel':
      cancelId = m.id;
      break;
    case 'preview':
      try {
        if (!py) throw new Error('Engine is not ready');
        const out = JSON.parse(py.preview(JSON.stringify(m.spec), m.tableId, m.rows)) as { columns: string[]; rows: unknown[][]; totalRows: number };
        post({ type: 'preview-result', id: m.id, columns: out.columns, rows: out.rows, totalRows: out.totalRows });
      } catch (e) {
        post({ type: 'error', id: m.id, message: e instanceof Error ? e.message : String(e) });
      }
      break;
    case 'run':
      if (busy) {
        post({ type: 'error', id: m.id, message: 'A run is already in progress' });
        break;
      }
      busy = true;
      void run(m.id, m.spec, m.sink).finally(() => {
        busy = false;
      });
      break;
  }
};
