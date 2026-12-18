/**
 * How many rows to ask the engine for next. Output never depends on the chunk size (tested for every format),
 * so it can follow the device: small first chunk to measure, then a byte budget and a time budget per chunk.
 * The time budget keeps progress and Cancel responsive and keeps a healthy run far away from the stall timeout.
 */
export const CHUNK = { first: 2_000, min: 500, max: 50_000, targetMs: 1_500 } as const;

export interface IChunkSample {
  rows: number;
  bytes: number;
  ms: number;
}

/** navigator.deviceMemory is Chromium only and capped at 8; unknown devices get the middle budget. */
export function chunkByteBudget(deviceMemoryGb: number | undefined): number {
  if (deviceMemoryGb !== undefined && deviceMemoryGb <= 2) return 2 * 1048576;
  if (deviceMemoryGb === undefined || deviceMemoryGb <= 4) return 6 * 1048576;
  return 12 * 1048576;
}

export function nextChunkRows(last: IChunkSample | null, maxFields: number, deviceMemoryGb: number | undefined): number {
  // A wide table must not materialise millions of cells at once, whatever the byte estimate says.
  const cellCap = Math.floor((deviceMemoryGb !== undefined && deviceMemoryGb <= 2 ? 200_000 : 800_000) / Math.max(1, maxFields));
  const cap = Math.max(CHUNK.min, Math.min(CHUNK.max, cellCap));
  if (!last || last.rows <= 0) return Math.min(cap, CHUNK.first);
  const byBytes = last.bytes > 0 ? (chunkByteBudget(deviceMemoryGb) * last.rows) / last.bytes : cap;
  const byTime = last.ms > 0 ? (CHUNK.targetMs * last.rows) / last.ms : cap;
  // At most double per step, so one unusually fast chunk cannot jump straight to the ceiling.
  const wanted = Math.min(byBytes, byTime, last.rows * 2);
  return Math.max(CHUNK.min, Math.min(cap, Math.floor(wanted)));
}
