import limits from './limits.json' with { type: 'json' };

export type TSinkChoice =
  | { ok: true; kind: 'fsa' | 'opfs' | 'blob'; notes: string[] }
  | { ok: false; reason: string };

export interface ISinkInputs {
  hasFilePicker: boolean;
  opfsSyncHandle: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
  estimatedBytes: number;
  /** 'memory' forces the in-memory path (useful in private windows); default 'auto'. */
  preference?: 'auto' | 'memory';
}

const MB = 1048576;
const fmt = (b: number) => `${Math.max(1, Math.round(b / MB))} MB`;

/**
 * Decide where the output is written. Order: a file the user picks (streams straight to disk),
 * then browser storage (OPFS) when the quota allows it, then memory when the output is small enough.
 * The estimate is rough, so every capacity check keeps a safety margin.
 */
export function chooseSink(i: ISinkInputs): TSinkChoice {
  const notes: string[] = [];
  if (i.preference === 'memory') {
    if (i.estimatedBytes * 1.2 <= limits.blobCapBytes) return { ok: true, kind: 'blob', notes };
    return { ok: false, reason: `Memory-only mode is limited to ${fmt(limits.blobCapBytes)}; this export is about ${fmt(i.estimatedBytes)}. Choose Automatic, or reduce rows or fields.` };
  }
  if (i.hasFilePicker) return { ok: true, kind: 'fsa', notes };

  if (i.opfsSyncHandle) {
    const free = i.quotaBytes !== null ? i.quotaBytes - (i.usageBytes ?? 0) : null;
    const need = i.estimatedBytes * 1.2 + 64 * MB;
    if (free === null || free >= need) {
      if (free !== null && i.quotaBytes !== null && i.quotaBytes < 2048 * MB) {
        notes.push(`Browser storage quota is only ${fmt(i.quotaBytes)} (private windows are often limited). Large exports may fail.`);
      }
      return { ok: true, kind: 'opfs', notes };
    }
    notes.push(`Browser storage has about ${fmt(free)} free but this export needs about ${fmt(need)}.`);
  }

  if (i.estimatedBytes * 1.2 <= limits.blobCapBytes) {
    notes.push('Saving through memory because this browser cannot stream to a file here.');
    return { ok: true, kind: 'blob', notes };
  }
  return {
    ok: false,
    reason: `This export is about ${fmt(i.estimatedBytes)}. This browser can only hold ${fmt(limits.blobCapBytes)} in memory and no streaming storage is available (or it has too little free space). Reduce the rows or fields, or use a current Chrome or Edge to save directly to a file.`,
  };
}
