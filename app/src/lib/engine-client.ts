import limits from './limits.json' with { type: 'json' };
import type { TFromWorker, TToWorker, TSinkRequest, IRunResult, IFeatureReport } from './protocol';
import type { TSpec } from './schema';

export interface IBootState {
  step: number;
  total: number;
  label: string;
}

/** The worker stopped answering and was terminated. The caller must boot a new client. */
export class WorkerStalledError extends Error {
  constructor() {
    super('The generator stopped responding and was restarted. Partial output was discarded. Try fewer rows or fields.');
    this.name = 'WorkerStalledError';
  }
}

interface IPending {
  resolve: (v: TFromWorker) => void;
  reject: (e: Error) => void;
  onProgress?: (p: { rows: number; total: number; bytes: number; elapsedMs: number }) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/** Main thread side of the worker protocol. One worker, one run at a time. */
export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, IPending>();
  private bootWaiters: { resolve: (v: { engineVersion: string; streamId: string; bootMs: number }) => void; reject: (e: Error) => void }[] = [];
  private featureWaiters: ((r: IFeatureReport) => void)[] = [];
  onBoot?: (s: IBootState) => void;

  constructor() {
    this.worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<TFromWorker>) => this.handle(ev.data);
    this.worker.onerror = (ev) => {
      const err = new Error(ev.message || 'Worker failed to start');
      this.bootWaiters.splice(0).forEach((w) => w.reject(err));
    };
  }

  private send(m: TToWorker) {
    this.worker.postMessage(m);
  }

  /** (Re)start the stall timer of one request. A silent worker cannot be interrupted, only terminated. */
  private watch(id: number, ms: number) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => this.stall(), ms);
  }

  private stall() {
    this.worker.terminate();
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) {
      clearTimeout(p.timer);
      p.reject(new WorkerStalledError());
    }
  }

  private handle(m: TFromWorker) {
    switch (m.type) {
      case 'boot-progress':
        this.onBoot?.({ step: m.step, total: m.total, label: m.label });
        break;
      case 'ready':
        this.bootWaiters.splice(0).forEach((w) => w.resolve({ engineVersion: m.engineVersion, streamId: m.streamId, bootMs: m.bootMs }));
        break;
      case 'boot-error':
        this.bootWaiters.splice(0).forEach((w) => w.reject(new Error(m.message)));
        break;
      case 'features':
        this.featureWaiters.splice(0).forEach((w) => w(m.report));
        break;
      case 'progress': {
        this.watch(m.id, limits.workerStallMs);
        this.pending.get(m.id)?.onProgress?.({ rows: m.rows, total: m.total, bytes: m.bytes, elapsedMs: m.elapsedMs });
        break;
      }
      case 'finalizing':
        this.watch(m.id, limits.workerFinalizeMs);
        break;
      default: {
        const p = this.pending.get(m.id);
        if (p) {
          clearTimeout(p.timer);
          this.pending.delete(m.id);
          p.resolve(m);
        }
      }
    }
  }

  boot(baseUrl: string) {
    return new Promise<{ engineVersion: string; streamId: string; bootMs: number }>((resolve, reject) => {
      this.bootWaiters.push({ resolve, reject });
      this.send({ type: 'boot', baseUrl });
    });
  }

  probe() {
    return new Promise<IFeatureReport>((resolve) => {
      this.featureWaiters.push(resolve);
      this.send({ type: 'probe' });
    });
  }

  async preview(spec: TSpec, tableId: number, rows: number): Promise<{ columns: string[]; rows: unknown[][]; totalRows: number }> {
    const id = this.nextId++;
    const r = await new Promise<TFromWorker>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      // While a run is busy the preview waits behind it, so only an idle worker is timed.
      if (this.pending.size === 1) this.watch(id, limits.workerStallMs);
      this.send({ type: 'preview', id, spec, tableId, rows });
    });
    if (r.type === 'preview-result') return { columns: r.columns, rows: r.rows, totalRows: r.totalRows };
    throw new Error(r.type === 'error' ? r.message : 'Unexpected preview response');
  }

  /** Returns the id (for cancel) and a promise for the outcome. */
  startRun(spec: TSpec, sink: TSinkRequest, onProgress: (p: { rows: number; total: number; bytes: number; elapsedMs: number }) => void) {
    const id = this.nextId++;
    const done = new Promise<{ status: 'done'; result: IRunResult } | { status: 'cancelled' }>((resolve, reject) => {
      this.pending.set(id, {
        onProgress,
        reject,
        resolve: (m) => {
          if (m.type === 'done') resolve({ status: 'done', result: m.result });
          else if (m.type === 'cancelled') resolve({ status: 'cancelled' });
          else if (m.type === 'error') reject(new Error(m.message));
          else reject(new Error('Unexpected run response'));
        },
      });
      this.watch(id, limits.workerStallMs);
      this.send({ type: 'run', id, spec, sink });
    });
    return { id, done };
  }

  cancel(id: number) {
    this.send({ type: 'cancel', id });
  }

  terminate() {
    this.worker.terminate();
  }
}
