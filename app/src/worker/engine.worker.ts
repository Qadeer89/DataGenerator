/// <reference lib="webworker" />
import limits from '../lib/limits.json';
import type { TFromWorker, TToWorker, IFeatureReport } from '../lib/protocol';
import { openSink, type ISink } from './sinks';

interface IPyProxy {
  getBuffer(type: 'u8'): { data: Uint8Array; release(): void };
  destroy(): void;
}
interface IPyRun {
  next(start: number, n: number): IPyProxy;
  destroy(): void;
}
interface IPyodide {
  loadPackage(name: string): Promise<unknown>;
  runPython(code: string): unknown;
  pyimport(name: string): { configure(s: string): void; preview(spec: string, n: number): string; Run(spec: string): IPyRun & { crc: number; bytes: number; rows: number }; ENGINE_VERSION: string; STREAM_ID: string };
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
    const src = await (await fetch(baseUrl + 'py/tdg_engine.py')).text();
    pyodide.FS.writeFile('/home/pyodide/tdg_engine.py', src);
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
  const spec = specObj as { rows: number; table: { fields: unknown[] } };
  const chunkRows = Math.min(50_000, Math.max(1_000, Math.floor(800_000 / spec.table.fields.length)));
  const t0 = performance.now();
  let sink: ISink | null = null;
  let pyRun: ReturnType<typeof py.Run> | null = null;
  try {
    sink = await openSink(sinkReq);
    pyRun = py.Run(JSON.stringify(specObj));
    let lastPost = 0;
    for (let start = 0; start < spec.rows; start += chunkRows) {
      if (cancelId === id) {
        await sink.abort();
        sink = null;
        post({ type: 'cancelled', id });
        return;
      }
      const n = Math.min(chunkRows, spec.rows - start);
      const proxy = pyRun.next(start, n);
      const buf = proxy.getBuffer('u8');
      try {
        await sink.write(buf.data);
      } finally {
        buf.release();
        proxy.destroy();
      }
      const now = performance.now();
      if (now - lastPost > 100) {
        lastPost = now;
        post({ type: 'progress', id, rows: start + n, bytes: pyRun.bytes, elapsedMs: now - t0 });
      }
      await tick(); // lets a cancel message get through between chunks
    }
    const closed = await sink.close();
    const result = { rows: pyRun.rows, bytes: pyRun.bytes, crc32: pyRun.crc >>> 0, ms: Math.round(performance.now() - t0), sink: sink.kind, blob: closed.blob };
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
        const out = JSON.parse(py.preview(JSON.stringify(m.spec), m.rows)) as { columns: string[]; rows: unknown[][] };
        post({ type: 'preview-result', id: m.id, columns: out.columns, rows: out.rows });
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
