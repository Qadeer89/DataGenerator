import type { TSpec } from './schema';

export type TSinkRequest =
  | { kind: 'fsa'; handle: FileSystemFileHandle }
  | { kind: 'opfs'; runId: string }
  | { kind: 'blob' };

export type TSinkKind = TSinkRequest['kind'];

export type TToWorker =
  | { type: 'boot'; baseUrl: string }
  | { type: 'probe' }
  | { type: 'preview'; id: number; spec: TSpec; tableId: number; rows: number }
  | { type: 'run'; id: number; spec: TSpec; sink: TSinkRequest }
  | { type: 'cancel'; id: number };

export interface IFeatureReport {
  opfsSyncHandle: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  webLocks: boolean;
}

export interface ITableResult {
  name: string;
  rows: number;
  bytes: number;
  crc32: number;
}

export interface IRunResult {
  /** Total rows over all tables. */
  rows: number;
  /** Size of the file that was written (the ZIP when there are several tables). */
  bytes: number;
  /** CRC32 of the table file for a single table; 0 for a ZIP (see tables for per-file CRCs). */
  crc32: number;
  tables: ITableResult[];
  ms: number;
  sink: TSinkKind;
  blob?: Blob;
}

export type TFromWorker =
  | { type: 'boot-progress'; step: number; total: number; label: string }
  | { type: 'ready'; engineVersion: string; streamId: string; bootMs: number }
  | { type: 'boot-error'; message: string }
  | { type: 'features'; report: IFeatureReport }
  | { type: 'preview-result'; id: number; columns: string[]; rows: unknown[][]; totalRows: number }
  | { type: 'progress'; id: number; rows: number; total: number; bytes: number; elapsedMs: number }
  | { type: 'finalizing'; id: number }
  | { type: 'done'; id: number; result: IRunResult }
  | { type: 'cancelled'; id: number }
  | { type: 'error'; id: number; message: string };
