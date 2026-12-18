import limits from '../lib/limits.json' with { type: 'json' };
import type { TSinkRequest, TSinkKind } from '../lib/protocol';

export interface ISink {
  readonly kind: TSinkKind;
  write(chunk: Uint8Array): Promise<void> | void;
  /** Finish successfully. */
  close(): Promise<{ blob?: Blob }>;
  /** Cancel or fail: release handles and remove partial output. Never throws. */
  abort(): Promise<void>;
}

export const STAGING_DIR = 'tdg-staging';

class BlobSink implements ISink {
  readonly kind = 'blob' as const;
  private parts: Uint8Array[] = [];
  private size = 0;
  write(chunk: Uint8Array) {
    this.size += chunk.byteLength;
    if (this.size > limits.blobCapBytes) {
      throw new Error(`The in-memory fallback is limited to ${Math.round(limits.blobCapBytes / 1048576)} MB. Use a browser that can save to a file or reduce rows.`);
    }
    // Copy: the chunk is a view into WASM memory that is reused by the next chunk.
    this.parts.push(chunk.slice());
  }
  async close() {
    return { blob: new Blob(this.parts as BlobPart[], { type: 'application/octet-stream' }) };
  }
  async abort() {
    this.parts = [];
  }
}

class FsaSink implements ISink {
  readonly kind = 'fsa' as const;
  private writer: FileSystemWritableFileStream | null = null;
  constructor(private handle: FileSystemFileHandle) {}
  async open() {
    this.writer = await this.handle.createWritable();
  }
  async write(chunk: Uint8Array) {
    if (!this.writer) throw new Error('sink not open');
    await this.writer.write(chunk.slice() as BufferSource);
  }
  async close() {
    await this.writer?.close();
    this.writer = null;
    return {};
  }
  async abort() {
    try {
      await this.writer?.abort();
    } catch {
      /* already closed */
    }
    this.writer = null;
  }
}

class OpfsSink implements ISink {
  readonly kind = 'opfs' as const;
  private access: FileSystemSyncAccessHandle | null = null;
  private dir: FileSystemDirectoryHandle | null = null;
  private offset = 0;
  constructor(private runId: string) {}
  get fileName() {
    return `${this.runId}.part`;
  }
  async open() {
    const root = await navigator.storage.getDirectory();
    this.dir = await root.getDirectoryHandle(STAGING_DIR, { create: true });
    const fh = await this.dir.getFileHandle(this.fileName, { create: true });
    this.access = await fh.createSyncAccessHandle();
    this.access.truncate(0);
  }
  write(chunk: Uint8Array) {
    if (!this.access) throw new Error('sink not open');
    const written = this.access.write(chunk, { at: this.offset });
    if (written !== chunk.byteLength) throw new Error(`Short write to browser storage (${written} of ${chunk.byteLength} bytes)`);
    this.offset += written;
  }
  async close() {
    this.access?.flush();
    this.access?.close();
    this.access = null;
    return {};
  }
  async abort() {
    try {
      this.access?.close();
    } catch {
      /* ignore */
    }
    this.access = null;
    try {
      await this.dir?.removeEntry(this.fileName);
    } catch {
      /* already gone */
    }
  }
}

export async function openSink(req: TSinkRequest): Promise<ISink> {
  if (req.kind === 'blob') return new BlobSink();
  if (req.kind === 'fsa') {
    const s = new FsaSink(req.handle);
    await s.open();
    return s;
  }
  const s = new OpfsSink(req.runId);
  await s.open();
  return s;
}
