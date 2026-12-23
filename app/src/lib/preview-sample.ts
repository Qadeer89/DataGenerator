/** Small real export used by the CSV, JSON and SQL preview tabs. It runs the normal export path on fewer rows. */
import { FORMATS } from './formats';
import { safeBaseName } from './safe-name';
import type { TSpec } from './schema';

export const SAMPLE_ROWS = 10;
export const SAMPLE_MAX_CHARS = 20_000;
export type TPreviewFormat = 'csv' | 'json' | 'sql';

export function sampleSpec(spec: TSpec, format: TPreviewFormat): TSpec {
  return { ...spec, format, tables: spec.tables.map((t) => (t.perParent ? t : { ...t, rows: Math.min(t.rows ?? SAMPLE_ROWS, SAMPLE_ROWS) })) };
}

/** Name the export uses for this table's file inside a ZIP (SQL files also carry a number prefix). */
export const entrySuffix = (tableName: string, format: TPreviewFormat) => `${safeBaseName(tableName)}.${FORMATS[format].ext}`;

/** Reads the stored (uncompressed) ZIP that ZipWriter produces, using its central directory. */
export function readStoredZip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.byteLength - 22;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('Unexpected ZIP layout');
  let at = v.getUint32(end + 16, true);
  return Array.from({ length: v.getUint16(end + 10, true) }, () => {
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    return { name, data: bytes.subarray(start, start + size) };
  });
}
