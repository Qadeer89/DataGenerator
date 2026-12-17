import type { TFromWorker, TToWorker, TSinkRequest, IRunResult, IFeatureReport } from './protocol';
import type { TSpec } from './schema';

export interface IBootState {
  step: number;
  total: number;
  label: string;
}

/** Main thread side of the worker protocol. One worker, one run at a time. */
export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: TFromWorker) => void; onProgress?: (p: { rows: number; total: number; bytes: number; elapsedMs: number }) => void }>();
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
        this.pending.get(m.id)?.onProgress?.({ rows: m.rows, total: m.total, bytes: m.bytes, elapsedMs: m.elapsedMs });
        break;
      }
      default: {
        const p = this.pending.get(m.id);
        if (p) {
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
    const r = await new Promise<TFromWorker>((resolve) => {
      this.pending.set(id, { resolve });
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
        resolve: (m) => {
          if (m.type === 'done') resolve({ status: 'done', result: m.result });
          else if (m.type === 'cancelled') resolve({ status: 'cancelled' });
          else if (m.type === 'error') reject(new Error(m.message));
          else reject(new Error('Unexpected run response'));
        },
      });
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
